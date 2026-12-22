import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { finishTour, tourDue } from "../lib/tour";
import { Pixel, type PixelName } from "./Pixel";

/* The first-run tour. Each step points at one part of the rail and
   introduces it with the character the website uses for the same idea:
   every device is a cell, its free memory is ATP, and so on. Shown once
   (finished or skipped), and again from Help → Take the tour. */

type Step = { at: string; px: PixelName; title: string; text: string };

const STEPS: Step[] = [
  {
    at: "network",
    px: "nucleus",
    title: "Your network's nucleus",
    text: "The coordinator runs on your main machine and keeps every device in step. Open it for its address, to add a device, or for settings.",
  },
  {
    at: "new",
    px: "mito",
    title: "Hand off work",
    text: "Run a command or give a task to Claude Code, Codex or another agent. Mitochondria puts it on whichever device has the most room.",
  },
  {
    at: "devices",
    px: "cell",
    title: "Every device is a cell",
    text: "Laptops, desktops and phones you've paired. Each shows its spare memory (its ATP) and which agents are installed and signed in.",
  },
  {
    at: "jobs",
    px: "ribosome",
    title: "Jobs, wherever they run",
    text: "A worker on each cell runs the work and streams its output back here, live. Stop, pause or rerun any of it.",
  },
  {
    at: "sessions",
    px: "cytoplasm",
    title: "Agent sessions",
    text: "Each agent works in its own copy of your repo on that device's disk. Read along, reply, and take the changes when they're ready.",
  },
  {
    at: "help",
    px: "membrane",
    title: "That's the cell",
    text: "Hover any icon for its name. The tour is here under Help whenever you want it again.",
  },
];

type Box = { top: number; left: number; right: number; bottom: number };

export function Tour() {
  const [step, setStep] = useState<number | null>(() => (tourDue(localStorage) ? 0 : null));
  const [box, setBox] = useState<Box | null>(null);

  const close = useCallback(() => {
    finishTour(localStorage);
    setStep(null);
  }, []);

  useEffect(() => {
    const open = () => setStep(0);
    window.addEventListener("mito:tour", open);
    return () => window.removeEventListener("mito:tour", open);
  }, []);

  // Steps whose part isn't on screen (a shares-only computer has no Jobs) are skipped.
  const steps = STEPS.filter((s) => document.querySelector(`[data-tour="${s.at}"]`));
  const cur = step != null ? steps[step] : undefined;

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
  const top = Math.max(12, Math.min(window.innerHeight - 220, mid - 60));
  return (
    <div className="tour fixed inset-0 z-[80]" role="dialog" aria-modal="true" aria-label={`Tour, step ${step + 1} of ${steps.length}: ${cur.title}`}>
      <button type="button" className="tour-veil absolute inset-0 cursor-default" aria-label="Skip the tour" onClick={close} />
      <span className="tour-ring" style={{ top: box.top - 5, left: box.left - 5, width: box.right - box.left + 10, height: box.bottom - box.top + 10 }} />
      <div key={cur.at} className="tour-card" style={{ top, left: box.right + 18 }}>
        <span className="tour-arrow" style={{ top: mid - top - 6 }} />
        <div className="flex items-start gap-3.5">
          <div className="tour-sprite"><Pixel name={cur.px} height={34} /></div>
          <div className="min-w-0">
            <div className="text-[11px] font-medium uppercase tracking-[.08em] text-faint">{step + 1} of {steps.length}</div>
            <div className="mt-0.5 text-[15px] font-semibold">{cur.title}</div>
            <p className="mt-1 text-[13px] leading-relaxed text-muted">{cur.text}</p>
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
