"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChangeEvent, CSSProperties } from "react";

/**
 * TAKE SURVEY — its own card under Home on the results page.
 *
 *   [ ☑  Take Survey                         25% CODE ]
 *        5 quick taps, then your code
 *
 * Tapping it dims the page and brings up one fixed-size card that slides through five questions:
 *   1. How well did The First Glimpse describe what's going on for you?   Spot on · Close · Not really
 *   2. Was the reading easy to follow?                                     Very easy · Mostly · Confusing in places
 *   3. Which part helped you most?            Key Dates · When You'll Know · In Your Favor · Take Action · Recap
 *   4. Will you act on the Take Action advice?                             Yes · Maybe · No
 *   5. Anything the reading missed? (text)   → "Send" appears centred under the card once they type;
 *                                              "Skip and get my code" finishes without text.
 * Each tap lights the choice for a beat, saves it, and slides to the next question. The bar at the top
 * fills as they go (tap it to go back). The last slide shows their 25% code with a Copy button, and
 * the card on the page keeps showing the code afterwards.
 *
 * Saves to /api/readings/feedback after every tap, so partial answers still count.
 * Renders nothing for crisis / support responses (hidden).
 */

interface ReadingFeedbackProps {
  readingId: string;
  topic: string;
  meta?: { engineVersion?: string; spine?: string; confidence?: string };
  /** True for crisis / support responses: the survey never shows. */
  hidden?: boolean;
}

type AnswerKey = "glimpse" | "clarity" | "bestPart" | "willAct";

const QUESTIONS: Array<{ key: AnswerKey; text: string; options: Array<[string, string]>; wrap?: boolean }> = [
  { key: "glimpse", text: "How well did The First Glimpse describe what's going on for you?", options: [["spot_on", "Spot on"], ["close", "Close"], ["not_really", "Not really"]] },
  { key: "clarity", text: "Was the reading easy to follow?", options: [["very", "Very easy"], ["mostly", "Mostly"], ["confusing", "Confusing in places"]] },
  { key: "bestPart", text: "Which part helped you most?", wrap: true, options: [["dates", "Key Dates"], ["know", "When You'll Know"], ["favor", "In Your Favor"], ["action", "Take Action"], ["recap", "Recap"]] },
  { key: "willAct", text: "Will you act on the Take Action advice?", options: [["yes", "Yes"], ["maybe", "Maybe"], ["no", "No"]] },
];
const LAST = QUESTIONS.length; // index of the text question (4); LAST + 1 is the thank-you slide
const ADVANCE_MS = 260;

export default function ReadingFeedback({ readingId, topic, meta, hidden }: ReadingFeedbackProps) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const [answers, setAnswers] = useState<Partial<Record<AnswerKey, string>>>({});
  const [text, setText] = useState("");
  const [code, setCode] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const advanceTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const entryRef = useRef<HTMLButtonElement | null>(null);
  const doneKey = `astro_survey_${readingId}`;

  // A survey already finished for this reading (e.g. a saved reading reopened) shows its code.
  useEffect(() => {
    if (!readingId) return;
    try {
      const saved = localStorage.getItem(doneKey);
      if (saved) { setDone(true); setCode(saved === "1" ? null : saved); setAt(LAST + 1); }
    } catch { /* storage is optional */ }
  }, [doneKey, readingId]);

  const close = useCallback(() => {
    clearTimeout(advanceTimer.current);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); // drop the phone keyboard first
    setOpen(false);
  }, []);

  // While open: Escape closes, and the page behind doesn't scroll.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [open, close]);

  useEffect(() => () => clearTimeout(advanceTimer.current), []);

  if (hidden || !readingId) return null;

  const post = async (body: Record<string, unknown>) => {
    const res = await fetch("/api/readings/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ readingId, topic, meta, ...body }),
    });
    if (!res.ok) throw new Error("save failed");
    return (await res.json()) as { ok: boolean; code?: string | null };
  };

  const choose = (key: AnswerKey, value: string, index: number) => {
    setAnswers((prev) => ({ ...prev, [key]: value }));
    try { navigator.vibrate?.(6); } catch { /* haptics are optional */ }
    post({ answers: { [key]: value } }).catch(() => setError("That didn't save. Please try again."));
    clearTimeout(advanceTimer.current);
    advanceTimer.current = setTimeout(() => setAt(index + 1), ADVANCE_MS); // a beat to see the choice, then slide
  };

  const finish = async (withText: boolean) => {
    setError(null);
    try {
      const result = await post({
        answers: withText && text.trim() ? { missed: text.trim() } : {},
        complete: true,
      });
      const issued = typeof result.code === "string" && result.code ? result.code : null;
      setCode(issued);
      setDone(true);
      setAt(LAST + 1);
      try { localStorage.setItem(doneKey, issued ?? "1"); } catch { /* storage is optional */ }
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    } catch {
      setError("That didn't send. Please try again.");
    }
  };

  const copy = async () => {
    if (!code) return;
    try { await navigator.clipboard.writeText(code); setCopied(true); } catch { /* clipboard is optional */ }
  };

  const showSend = open && at === LAST && !!text.trim();

  return (
    <>
      <button ref={entryRef} type="button" className={`sv-entry${done ? " done" : ""}`} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <span className="sv-ico" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M9 3h6a1 1 0 0 1 1 1v1h2a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h2V4a1 1 0 0 1 1-1Z" /><path d="m9 13 2 2 4-4" /></svg>
        </span>
        <span className="sv-txt">
          <span className="sv-t">Take Survey</span>
          <span className="sv-s">{done ? "Thank you for helping" : "5 quick taps, then your code"}</span>
        </span>
        <span className="sv-code">{done && code ? `Code: ${code}` : "25% Code"}</span>
      </button>

      <div className={`sv-layer${open ? " open" : ""}`} role="dialog" aria-modal="true" aria-label="Survey" aria-hidden={!open}
        onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
        <div className="sv-card">
          <div className="sv-in">
            <div className="sv-top">
              <span className="sv-step">{at <= LAST ? `Question ${at + 1} of 5` : "All done"}</span>
              <button type="button" className="sv-x" aria-label="Close survey" onClick={close} tabIndex={open ? 0 : -1}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </div>
            <div className="sv-bar">
              {Array.from({ length: 5 }, (_, k) => (
                <button key={k} type="button" className={`sv-seg${k < at ? " on" : ""}`} tabIndex={-1} aria-hidden="true"
                  onClick={() => { if (!done && k < at) setAt(k); }} />
              ))}
            </div>
            <div className="sv-view">
              <div className="sv-track" style={{ transform: `translateX(${-at * 100}%)` } as CSSProperties}>
                {QUESTIONS.map((q, i) => (
                  <div key={q.key} className="sv-q" aria-hidden={at !== i}>
                    <h3>{q.text}</h3>
                    <div className={`sv-opts${q.wrap ? " wrap" : ""}`}>
                      {q.options.map(([value, label]) => (
                        <button key={value} type="button" className="sv-opt" aria-pressed={answers[q.key] === value}
                          tabIndex={open && at === i ? 0 : -1} onClick={() => choose(q.key, value, i)}>
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
                <div className="sv-q" aria-hidden={at !== LAST}>
                  <h3>Anything the reading missed?</h3>
                  <textarea value={text} maxLength={500} tabIndex={open && at === LAST ? 0 : -1} aria-label="Anything the reading missed? Optional."
                    placeholder="Something it got wrong, or something you wish it covered…"
                    onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setText(e.target.value)} />
                  <button type="button" className="sv-skip" tabIndex={open && at === LAST ? 0 : -1} onClick={() => void finish(false)}>
                    Skip and get my code
                  </button>
                </div>
                <div className="sv-q sv-done" aria-hidden={at !== LAST + 1}>
                  <h3>Thank you</h3>
                  {code ? (
                    <>
                      <p>Your answers shape every reading after this one. Here&apos;s your code for 25% off.</p>
                      <div className="sv-codebox">
                        <b>{code}</b>
                        <button type="button" className="sv-copy" tabIndex={open && at === LAST + 1 ? 0 : -1} onClick={() => void copy()}>
                          {copied ? "Copied" : "Copy"}
                        </button>
                      </div>
                      <small>One use per account, at checkout.</small>
                    </>
                  ) : (
                    <p>Your answers shape every reading after this one.</p>
                  )}
                </div>
              </div>
            </div>
            {error && <p className="sv-error" role="alert">{error}</p>}
          </div>
        </div>
        <div className="sv-below">
          <button type="button" className={`sv-send${showSend ? " show" : ""}`} tabIndex={showSend ? 0 : -1} onClick={() => void finish(true)}>
            Send
          </button>
        </div>
        <p className="sv-note">Your answers aren&apos;t linked to your name. They&apos;re only used to improve readings.</p>
      </div>

      <style jsx>{`
        .sv-entry, .sv-entry *, .sv-layer, .sv-layer * { box-sizing: border-box; }
        .sv-entry {
          position: relative; display: flex; align-items: center; gap: 14px; width: 100%; margin: 26px 0 0; padding: 16px 18px;
          border: 0; border-radius: 20px; cursor: pointer; text-align: left; color: #fff; isolation: isolate;
          background: linear-gradient(150deg, rgba(var(--metal), 0.5), rgba(var(--metal), 0.1) 35%, rgba(255, 255, 255, 0.07) 60%, rgba(var(--metal), 0.4));
          box-shadow: 0 0 22px rgba(var(--metal), 0.08), 0 16px 40px rgba(0, 0, 0, 0.4);
        }
        .sv-entry::before {
          content: ""; position: absolute; inset: 1px; z-index: -1; border-radius: 19px;
          background: radial-gradient(90% 140% at 0% 0%, rgba(var(--t1), 0.14), transparent 60%), linear-gradient(170deg, rgba(var(--card-a), 0.97), rgba(var(--card-b), 0.97));
        }
        .sv-entry:active { transform: scale(0.985); }
        .sv-ico { flex: none; width: 42px; height: 42px; border-radius: 13px; display: grid; place-items: center; color: rgb(var(--metal)); border: 1px solid rgba(var(--metal), 0.35); background: rgba(var(--metal), 0.07); }
        .sv-txt { flex: 1; min-width: 0; }
        .sv-t { display: block; font: 500 22px/1.15 var(--display); color: #fff; }
        .sv-s { display: block; margin-top: 3px; font: 500 15px/1.3 var(--display); color: var(--label-c); }
        .sv-code {
          flex: none; padding: 6px 11px; border-radius: 999px; border: 1px solid rgba(var(--metal), 0.55); background: rgba(var(--metal), 0.08);
          font: 600 9.5px/1.3 var(--caps); letter-spacing: 0.18em; text-transform: uppercase; color: var(--metal-hi); box-shadow: 0 0 14px rgba(var(--metal), 0.18); white-space: nowrap;
        }
        .sv-entry.done .sv-code { border-color: rgba(var(--t1), 0.55); color: var(--accent); background: rgba(var(--t1), 0.08); box-shadow: 0 0 14px rgba(var(--t1), 0.2); }

        .sv-layer {
          position: fixed; inset: 0; z-index: 70; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 0 18px;
          background: rgba(2, 3, 8, 0.72); -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px);
          opacity: 0; visibility: hidden; transition: opacity 0.35s ease, visibility 0s linear 0.35s;
        }
        .sv-layer.open { opacity: 1; visibility: visible; transition: opacity 0.35s ease; }
        .sv-card {
          position: relative; width: 100%; max-width: 360px; height: 372px; border-radius: 24px; padding: 1px;
          transform: translateY(14px) scale(0.97); transition: transform 0.45s cubic-bezier(0.22, 1, 0.36, 1);
          background: linear-gradient(150deg, rgba(var(--metal), 0.6), rgba(var(--metal), 0.14) 35%, rgba(255, 255, 255, 0.08) 60%, rgba(var(--metal), 0.5));
          box-shadow: 0 0 40px rgba(var(--t1), 0.14), 0 30px 70px rgba(0, 0, 0, 0.6);
        }
        .sv-layer.open .sv-card { transform: none; }
        .sv-in {
          position: relative; height: 100%; border-radius: 23px; overflow: hidden; display: flex; flex-direction: column;
          background: radial-gradient(90% 60% at 50% 0%, rgba(var(--t1), 0.13), transparent 65%), linear-gradient(170deg, rgba(var(--card-a), 0.99), rgba(var(--card-b), 0.99));
        }
        .sv-top { flex: none; display: flex; align-items: center; justify-content: space-between; padding: 14px 10px 0 20px; }
        .sv-step { font: 600 9.5px var(--caps); letter-spacing: 0.24em; text-transform: uppercase; color: rgba(var(--metal), 0.85); }
        .sv-x { width: 44px; height: 44px; display: grid; place-items: center; border: 0; background: none; color: #8e9ab0; cursor: pointer; border-radius: 12px; }
        .sv-bar { flex: none; display: flex; gap: 6px; padding: 10px 20px 0; }
        .sv-seg { flex: 1; height: 3px; padding: 0; border: 0; border-radius: 2px; background: rgba(255, 255, 255, 0.1); overflow: hidden; position: relative; cursor: pointer; }
        .sv-seg::after {
          content: ""; position: absolute; inset: 0; background: var(--accent); box-shadow: 0 0 8px var(--accent);
          transform: scaleX(0); transform-origin: left; transition: transform 0.45s cubic-bezier(0.22, 1, 0.36, 1);
        }
        .sv-seg.on::after { transform: scaleX(1); }
        .sv-view { position: relative; flex: 1; overflow: hidden; }
        .sv-track { display: flex; height: 100%; transition: transform 0.55s cubic-bezier(0.22, 1, 0.36, 1); }
        .sv-q { flex: 0 0 100%; min-width: 0; height: 100%; padding: 22px 20px 18px; display: flex; flex-direction: column; }
        .sv-q h3 { margin: 0 0 18px; font: 500 24px/1.25 var(--display); color: #fff; text-wrap: balance; }
        .sv-opts { display: flex; flex-direction: column; gap: 8px; }
        .sv-opts.wrap { flex-direction: row; flex-wrap: wrap; }
        .sv-opt {
          min-height: 44px; padding: 0 16px; border-radius: 14px; border: 1px solid rgba(255, 255, 255, 0.12); background: rgba(255, 255, 255, 0.03);
          color: #e3e9f2; font: 500 18px var(--display); text-align: left; cursor: pointer;
          transition: border-color 0.2s, background-color 0.2s, color 0.2s, box-shadow 0.2s, transform 0.15s;
        }
        .sv-opts.wrap .sv-opt { border-radius: 999px; text-align: center; padding: 0 15px; }
        .sv-opt[aria-pressed="true"] { border-color: rgba(var(--t1), 0.65); background: rgba(var(--t1), 0.14); color: #fff; box-shadow: 0 0 16px rgba(var(--t1), 0.22); }
        .sv-opt:active { transform: scale(0.98); }
        textarea {
          flex: 1; width: 100%; min-height: 0; padding: 14px 16px; border-radius: 16px; border: 1px solid rgba(255, 255, 255, 0.12);
          background: rgba(0, 0, 0, 0.3); color: #f2f5fa; font: italic 18px/1.5 var(--display); resize: none; outline: none;
        }
        textarea:focus { border-color: rgba(var(--t1), 0.5); }
        .sv-skip {
          align-self: center; margin-top: 8px; min-height: 36px; padding: 0 10px; border: 0; background: none; color: #7f8ea8; font: 500 15px var(--display);
          cursor: pointer; text-decoration: underline; text-underline-offset: 3px; text-decoration-color: rgba(127, 142, 168, 0.4);
        }
        .sv-done { align-items: center; justify-content: center; text-align: center; }
        .sv-done h3 { margin-bottom: 8px; }
        .sv-done p { margin: 0 0 18px; font: 500 17px/1.45 var(--display); color: var(--label-c); }
        .sv-codebox { display: flex; align-items: center; gap: 10px; padding: 10px 10px 10px 18px; border-radius: 16px; border: 1px dashed rgba(var(--metal), 0.6); background: rgba(var(--metal), 0.06); }
        .sv-codebox b { font: 600 17px var(--caps); letter-spacing: 0.16em; color: var(--metal-hi); }
        .sv-copy {
          min-height: 36px; padding: 0 14px; border-radius: 999px; border: 1px solid rgba(var(--metal), 0.45); background: rgba(var(--metal), 0.1);
          color: var(--metal-hi); font: 600 9.5px var(--caps); letter-spacing: 0.2em; text-transform: uppercase; cursor: pointer;
        }
        .sv-done small { display: block; margin-top: 12px; font-size: 11px; color: #7f8ea8; }
        .sv-error { position: absolute; left: 0; right: 0; bottom: 8px; margin: 0; text-align: center; font-size: 12px; color: #fca5a5; }
        .sv-below { height: 76px; display: flex; align-items: center; justify-content: center; }
        .sv-send {
          height: 50px; min-width: 180px; padding: 0 28px; border-radius: 999px; cursor: pointer; opacity: 0; transform: translateY(-8px); pointer-events: none;
          border: 1px solid rgba(var(--metal), 0.55); color: var(--metal-hi); font: 600 11px var(--caps); letter-spacing: 0.24em; text-transform: uppercase;
          background: radial-gradient(90% 140% at 50% -40%, rgba(var(--metal), 0.22), transparent 60%), linear-gradient(180deg, rgba(var(--card-a), 0.97), rgba(var(--card-b), 0.97));
          box-shadow: 0 0 22px rgba(var(--metal), 0.16); transition: opacity 0.35s ease, transform 0.45s cubic-bezier(0.22, 1, 0.36, 1);
        }
        .sv-send.show { opacity: 1; transform: none; pointer-events: auto; }
        .sv-note { position: absolute; left: 0; right: 0; bottom: calc(env(safe-area-inset-bottom, 0px) + 18px); margin: 0; padding: 0 30px; text-align: center; font-size: 11px; line-height: 1.5; color: #6f7c94; }
        button:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
        @media (prefers-reduced-motion: reduce) {
          .sv-track, .sv-card, .sv-layer, .sv-send, .sv-seg::after { transition: none !important; }
        }
      `}</style>
    </>
  );
}
