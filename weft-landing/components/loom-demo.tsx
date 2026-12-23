"use client";

import { useEffect, useRef } from "react";

/* The real desktop app, filmed on a scripted run (launch-video/scripts/app).
   Each clip is public/app/<name>.mp4, with a still of its best moment as <name>.webp. */
const CLIPS = {
  home: "The Mitochondria desktop app: a task for Claude Code is typed on the Home page and sent, and the page fills with the agents running it",
  jobs: "The Jobs page: running, queued and finished work, with the device each job landed on",
  loom: "Loom: a Claude agent on the desktop and a Codex agent on the MacBook working side by side and messaging each other",
  terminals: "The Terminals page: Claude Code running in a terminal on the desktop",
  devices: "The Devices page: free memory on each machine, and where the desktop's memory goes",
  grid: "The Terminals page in grid view: Claude Code, Codex, a shell and Gemini on three devices",
} as const;

export type AppClip = keyof typeof CLIPS;

/** A page of the desktop app. It plays while it is on screen, and stays a still for people who prefer less motion. */
export function AppDemo({ clip, className = "" }: { clip: AppClip; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const v = ref.current;
    if (!v || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const io = new IntersectionObserver(([e]) => {
      // play() is refused in some battery savers: the still is then what shows.
      if (e.isIntersecting) v.play().catch(() => {});
      else v.pause();
    }, { threshold: 0.15 });
    io.observe(v);
    return () => io.disconnect();
  }, []);

  return (
    <div className={`overflow-hidden rounded-[10px] bg-[#121211] shadow-[0_0_0_1px_rgb(255_255_255/.1),0_0_0_2px_rgb(0_0_0/.55),0_50px_100px_-40px_rgb(0_0_0/.6)] sm:rounded-xl ${className}`}>
      {/* On a phone the window is cropped to its left side, so its text stays readable. */}
      <video
        ref={ref}
        src={`/app/${clip}.mp4`}
        poster={`/app/${clip}.webp`}
        width={2040}
        height={1308}
        muted
        loop
        playsInline
        preload="none"
        aria-label={CLIPS[clip]}
        className="block h-[440px] w-full object-cover object-left-top sm:aspect-[2040/1308] sm:h-auto"
      />
    </div>
  );
}
