import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { hrefOf } from "../lib/router";
import { finishTour, tourDue, tourSteps } from "../lib/tour";
import { part } from "../lib/anatomy";
import { Pixel } from "./Pixel";
import { Story } from "./Story";

/* The first-run tour. Each step points at one part of the rail, opens its
   page behind the card, and introduces it with the character the rail and
   the website use for the same idea: every device is a cell, its free
   memory is ATP, and so on. When it ends you're back where you started.
   Shown once (finished or skipped), and again from Help → Take the tour. */

type Box = { top: number; left: number; right: number; bottom: number };

export function Tour() {
  const [step, setStep] = useState<number | null>(() => (tourDue(localStorage) ? 0 : null));
  const [box, setBox] = useState<Box | null>(null);
  const from = useRef<string | null>(null);

  const close = useCallback(() => {
    finishTour(localStorage);
    setStep(null);
    if (from.current != null && location.hash !== from.current) location.hash = from.current;
    from.current = null;
  }, []);

  useEffect(() => {
    const open = () => setStep(0);
    window.addEventListener("mito:tour", open);
    return () => window.removeEventListener("mito:tour", open);
  }, []);

  // Steps whose part isn't on screen (a shares-only computer has no Jobs) are skipped.
  const steps = tourSteps((at) => !!document.querySelector(`[data-tour="${at}"]`));
  const cur = step != null ? steps[step] : undefined;

  // Open the step's page behind the card.
  useEffect(() => {
    if (!cur) return;
    from.current ??= location.hash || "#/";
    const want = hrefOf(cur.page);
    if (location.hash !== want) location.hash = want;
  }, [cur]);

  useLayoutEffect(() => {
    if (!cur) return;
    const measure = () => {
      const r = document.querySelector(`[data-tour="${cur.at}"]`)?.getBoundingClientRect();
      setBox(r ? { top: r.top, left: r.left, right: r.right, bottom: r.bottom } : null);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [cur]);

  useEffect(() => {
    if (step == null) return;
    const on = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if (e.key === "ArrowRight" || e.key === "Enter") setStep((s) => (s == null ? s : s + 1 < steps.length ? s + 1 : (close(), null)));
      if (e.key === "ArrowLeft") setStep((s) => (s ? s - 1 : s));
    };
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  }, [step, steps.length, close]);

  if (step == null || !cur || !box) return null;
  const last = step === steps.length - 1;
  const mid = (box.top + box.bottom) / 2;
  const tall = cur.scene ? 560 : 240;
  const top = Math.max(12, Math.min(window.innerHeight - tall, mid - (cur.scene ? 160 : 60)));
  const parts = [cur.px, ...(cur.also ?? [])].map(part);
  return (
    <div className="tour fixed inset-0 z-[80]" role="dialog" aria-modal="true" aria-label={`Tour, step ${step + 1} of ${steps.length}: ${cur.title}`}>
      <button type="button" className="tour-veil absolute inset-0 cursor-default" aria-label="Skip the tour" onClick={close} />
      <span className="tour-ring" style={{ top: box.top - 5, left: box.left - 5, width: box.right - box.left + 10, height: box.bottom - box.top + 10 }} />
      <div key={cur.at} className={`tour-card ${cur.scene ? "wide" : ""}`} style={{ top, left: box.right + 18 }}>
        <span className="tour-arrow" style={{ top: mid - top - 6 }} />
        {cur.scene && <Story id={cur.scene} className="tour-story" />}
        <div className="flex items-start gap-3.5">
          <div className="tour-sprite"><Pixel name={cur.px} height={34} /></div>
          <div className="min-w-0">
            <div className="text-[11px] font-medium uppercase tracking-[.08em] text-faint">{step + 1} of {steps.length}</div>
            <div className="mt-0.5 text-[15px] font-semibold">{cur.title}</div>
            {/* the analogy, said plainly */}
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {parts.map((p) => <span key={p.px} className="part-tag"><Pixel name={p.px} height={13} still /><b>{p.name}</b> = {p.is}</span>)}
            </div>
            <p className="mt-2 text-[13px] leading-relaxed text-muted">{cur.text}</p>
          </div>
        </div>
        <div className="mt-4 flex items-center gap-2">
          <span className="flex gap-1" aria-hidden>
            {steps.map((s, i) => <i key={s.at} className={`tour-pip ${i === step ? "on" : ""}`} />)}
          </span>
          <span className="flex-1" />
          {!last && <button type="button" onClick={close} className="h-7 rounded-md px-2.5 text-[13px] text-muted hover:text-ink">Skip</button>}
          {step > 0 && <button type="button" onClick={() => setStep(step - 1)} className="h-7 rounded-md px-2.5 text-[13px] text-muted hover:text-ink">Back</button>}
          <button type="button" autoFocus onClick={() => (last ? close() : setStep(step + 1))} className="h-7 rounded-md bg-ink px-3 text-[13px] font-medium text-canvas">
            {last ? "Done" : "Next"}
          </button>
        </div>
      </div>
    </div>
  );
}
