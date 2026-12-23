"use client";

import Lenis from "lenis";
import { useEffect, useState, useSyncExternalStore } from "react";

/** Smooth scrolling, smooth in-page links, the header's border and reveal-on-scroll. */
export function SiteEffects() {
  useEffect(() => {
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let lenis: Lenis | null = null;
    let frame = 0;
    if (!reduce) {
      lenis = new Lenis({ duration: 1.15, easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)), wheelMultiplier: 0.9 });
      const raf = (time: number) => {
        lenis?.raf(time);
        frame = requestAnimationFrame(raf);
      };
      frame = requestAnimationFrame(raf);
    }

    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[href^="#"]');
      if (!a) return;
      const id = a.getAttribute("href")!;
      const target = id === "#" ? 0 : document.querySelector<HTMLElement>(id);
      if (target === null) return;
      e.preventDefault();
      if (lenis) lenis.scrollTo(target, { offset: -64, duration: 1.2 });
      else if (target === 0) scrollTo({ top: 0 });
      else target.scrollIntoView();
      history.replaceState(null, "", id === "#" ? location.pathname : id);
    };
    document.addEventListener("click", onClick);

    // Past the hero the header floats; the link for the section in view is marked.
    const header = document.querySelector(".site-header");
    const links = [...document.querySelectorAll<HTMLAnchorElement>(".site-nav .nav-link")];
    const spots = links.map((a) => document.querySelector<HTMLElement>(a.getAttribute("href") ?? "")).filter((s): s is HTMLElement => s !== null);
    const onScroll = () => {
      header?.classList.toggle("floating", scrollY > 4);
      const line = innerHeight * 0.35;
      let at: HTMLElement | null = null;
      for (const s of spots) if (s.getBoundingClientRect().top <= line) at = s;
      // Only the current link carries the attribute, so the top of the page matches the server's HTML.
      for (const a of links) {
        if (at !== null && a.getAttribute("href") === `#${at.id}`) a.setAttribute("aria-current", "true");
        else a.removeAttribute("aria-current");
      }
    };
    addEventListener("scroll", onScroll, { passive: true });
    onScroll();

    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          if (e.isIntersecting) {
            e.target.classList.add("in");
            io.unobserve(e.target);
          }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    );
    document.querySelectorAll(".reveal").forEach((el) => io.observe(el));

    return () => {
      cancelAnimationFrame(frame);
      lenis?.destroy();
      document.removeEventListener("click", onClick);
      removeEventListener("scroll", onScroll);
      io.disconnect();
    };
  }, []);
  return null;
}

/* ---- theme ---- */

type Theme = "dark" | "light";
const themeListeners = new Set<() => void>();
const readTheme = (): Theme => (document.documentElement.dataset.theme === "light" ? "light" : "dark");

export function ThemeToggle() {
  const theme = useSyncExternalStore(
    (cb) => {
      themeListeners.add(cb);
      return () => themeListeners.delete(cb);
    },
    readTheme,
    () => "dark" as Theme,
  );
  const flip = () => {
    const next: Theme = theme === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("mito-theme", next);
    } catch {}
    themeListeners.forEach((l) => l());
  };
  return (
    <button
      type="button"
      onClick={flip}
      aria-label={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
      className="on-sky grid size-8 place-items-center rounded-lg bg-chip text-mut shadow-[inset_0_0_0_1px_var(--line)] transition-colors hover:text-hi"
    >
      {theme === "light" ? (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
          <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
        </svg>
      ) : (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
      )}
    </button>
  );
}

/** The section links on a phone, where the header has no room for them. */
export function MobileMenu({ links, extra }: { links: string[][]; extra: string[][] }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest(".mnav")) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("click", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("click", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <div className="mnav relative md:hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls="mnav-sheet"
        aria-label={open ? "Close the menu" : "Open the menu"}
        className="on-sky grid size-8 place-items-center rounded-lg bg-chip text-hi shadow-[inset_0_0_0_1px_var(--line)]"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
          <path className="mnav-bar" d={open ? "M6 6l12 12" : "M4 8h16"} />
          <path className="mnav-bar" d={open ? "M18 6L6 18" : "M4 16h16"} />
        </svg>
      </button>
      <div id="mnav-sheet" className="mnav-sheet" data-open={open} inert={!open}>
        {links.map(([h, l]) => (
          <a key={h} href={h} onClick={() => setOpen(false)}>
            {l}
          </a>
        ))}
        <hr />
        {extra.map(([h, l]) => (
          <a key={h} href={h} onClick={() => setOpen(false)} {...(h.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})}>
            {l}
          </a>
        ))}
      </div>
    </div>
  );
}

/** Runs before paint so a saved light theme never flashes dark. */
export const themeScript = `try{var t=localStorage.getItem("mito-theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t;}catch(e){}`;

/** The repository's star count, fetched from GitHub in the visitor's browser (the site
    stays static). Nothing shows until it arrives, or if GitHub doesn't answer. */
export function GithubStars({ repo }: { repo: string }) {
  const [stars, setStars] = useState<number | null>(null);
  useEffect(() => {
    const path = repo.replace(/^https:\/\/github\.com\//, "");
    const ctl = new AbortController();
    fetch(`https://api.github.com/repos/${path}`, { signal: ctl.signal, headers: { Accept: "application/vnd.github+json" } })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => typeof d?.stargazers_count === "number" && setStars(d.stargazers_count))
      .catch(() => {});
    return () => ctl.abort();
  }, [repo]);
  if (stars === null) return null;
  const n = stars >= 1000 ? `${(stars / 1000).toFixed(stars >= 10000 ? 0 : 1).replace(/\.0$/, "")}k` : String(stars);
  return (
    <span className="gh-stars" aria-label={`${stars} stars on GitHub`}>
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path fill="currentColor" d="M8 .25a.75.75 0 0 1 .673.418l1.882 3.815 4.21.612a.75.75 0 0 1 .416 1.279l-3.046 2.97.719 4.192a.751.751 0 0 1-1.088.791L8 12.347l-3.766 1.98a.75.75 0 0 1-1.088-.79l.72-4.194L.818 6.374a.75.75 0 0 1 .416-1.28l4.21-.611L7.327.668A.75.75 0 0 1 8 .25Z" />
      </svg>
      {n}
    </span>
  );
}
