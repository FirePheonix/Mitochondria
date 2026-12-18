"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AGENT_NAME, AgentMark, type AgentKey } from "./agent-mark";

/**
 * The hero's slot: one agent at a time, rolling up to the next every few
 * seconds, and the slot's width easing to fit each name. Holds still for
 * people who prefer reduced motion.
 */
const AGENTS: AgentKey[] = ["claude", "codex", "gemini", "antigravity", "opencode"];
const EVERY_MS = 2400;

export function AgentSlot() {
  // The first agent is repeated at the end so the roll can loop seamlessly.
  const items = [...AGENTS, AGENTS[0]];
  const [i, setI] = useState(0);
  const [animate, setAnimate] = useState(true);
  const [width, setWidth] = useState<number | null>(null);
  const refs = useRef<(HTMLSpanElement | null)[]>([]);

  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => {
      setAnimate(true);
      setI((n) => n + 1);
    }, EVERY_MS);
    return () => clearInterval(t);
  }, []);

  // After rolling onto the repeated first item, jump back to the real one without animating.
  useEffect(() => {
    if (i !== AGENTS.length) return;
    const t = setTimeout(() => {
      setAnimate(false);
      setI(0);
    }, 700);
    return () => clearTimeout(t);
  }, [i]);

  useLayoutEffect(() => {
    const measure = () => setWidth(refs.current[i]?.offsetWidth ?? null);
    measure();
    addEventListener("resize", measure);
    return () => removeEventListener("resize", measure);
  }, [i]);

  return (
    <span
      className="slot"
      style={{ width: width ?? undefined, transition: animate ? undefined : "none" }}
      aria-live="polite"
    >
      <span
        className="slot-reel"
        style={{ transform: `translateY(${-i * 1.2}em)`, transition: animate ? undefined : "none" }}
      >
        {items.map((a, k) => (
          <span
            key={k}
            ref={(el) => {
              refs.current[k] = el;
            }}
            className="slot-item"
            data-agent={a}
            aria-hidden={k !== i}
          >
            <AgentMark agent={a} size="0.74em" />
            {AGENT_NAME[a]}
          </span>
        ))}
      </span>
    </span>
  );
}
