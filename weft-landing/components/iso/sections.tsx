"use client";

import { DropoutArt } from "./dropout";
import { FLEET_LOOP, FleetArt, STEPS, STILL } from "./fleet";
import { useClock } from "./kit";
import { PatchArt } from "./patch";

/* The fleet story with its four steps under it: the step playing is lit,
   with a bar filling under it; click one to jump there. */
export function FleetSection() {
  const clock = useClock(FLEET_LOOP, STILL);
  const { t, seek } = clock;
  const active = STEPS.reduce((n, s, i) => (t >= s.at ? i : n), 0);
  const end = (i: number) => (i + 1 < STEPS.length ? STEPS[i + 1].at : FLEET_LOOP);

  return (
    <section id="subagents" className="rule scroll-mt-16">
      <div className="pad reveal py-16 sm:py-20">
        <div className="label">the problem</div>
        <h2 className="h-sec mt-5 max-w-3xl">
          Your RAM is getting wasted on you.
          <br />
          <span className="dim">Your other machines sit idle.</span>
        </h2>
        <p className="lede mt-5 max-w-xl">
          An orchestrator splits big work into subagents. Mitochondria runs each one on whichever of your devices has room, and hands the results back.
        </p>
      </div>

      <div className="px-3 pb-6 sm:px-8">
        <FleetArt clock={clock} />
      </div>

      <ol className="grid border-t border-[var(--line)] sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map((s, i) => {
          const lit = i === active;
          const u = Math.min(1, Math.max(0, (t - s.at) / (end(i) - s.at)));
          return (
            <li key={s.title} className="relative border-[var(--line)] max-lg:border-b lg:border-l lg:first:border-l-0">
              <button type="button" onClick={() => seek(s.at + 0.01)} className={`block w-full px-6 pt-6 pb-7 text-left transition-opacity duration-500 ${lit ? "" : "opacity-45 hover:opacity-75"}`}>
                <span className="font-mono text-[11px] tracking-normal text-faint">0{i + 1}</span>
                <span className="mt-2 block text-[16px] font-medium text-hi">{s.title}</span>
                <span className="mt-1.5 block text-[14px] leading-[1.55] text-mut">{s.text}</span>
              </button>
              <span aria-hidden className="absolute inset-x-6 top-0 h-[2px] overflow-hidden rounded-full">
                <span className="block h-full origin-left bg-[var(--hi)]" style={{ transform: `scaleX(${lit ? u : 0})` }} />
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/* Two smaller drawings side by side, each with what it shows. */
export function IsoBand() {
  const tiles = [
    { Art: DropoutArt, title: "Devices drop, work doesn't", text: "Close the lid and walk away. After 30 seconds without a heartbeat, the job starts again on another device. When the first one comes back, its stale copy is stopped." },
    { Art: PatchArt, title: "The work comes home", text: "A finished job's changes stay on the device that made them until you want them. mito diff shows them on your laptop; mito apply puts them in your repo." },
  ];
  return (
    <section className="rule">
      <div className="grid lg:grid-cols-2">
        {tiles.map(({ Art, title, text }, i) => (
          <div key={title} className={`reveal flex flex-col px-6 pt-10 pb-10 sm:px-10 ${i ? "border-[var(--line)] max-lg:border-t lg:border-l" : ""}`}>
            <div className="flex min-h-[280px] flex-1 items-center justify-center">
              <div className="w-full max-w-[520px]">
                <Art />
              </div>
            </div>
            <h3 className="mt-6 text-[18px] font-medium text-hi">{title}</h3>
            <p className="mt-2 max-w-[52ch] text-[15px] leading-[1.6] text-mut">{text}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
