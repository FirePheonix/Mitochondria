"use client";

import { useEffect, useRef, useState } from "react";
import { DOWNLOADS, type OsKey } from "@/lib/site";
import { useOs } from "@/lib/use-os";
import { MARKS } from "./platform-marks";

const ORDER: OsKey[] = ["windows", "mac", "linux", "android"];

/**
 * The hero's main button: the installer for the visitor's own OS, with its
 * logo, and a menu for the others.
 */
export function OsDownload() {
  const os = useOs();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const d = os ? DOWNLOADS[os] : null;
  const Mark = os ? MARKS[os] : null;

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <div ref={box} className="relative">
      <div className="dl-split">
        <a className="dl-main !pl-3" href={d ? d.href : "#download"}>
          {Mark ? (
            <span className="os-badge text-[#111]">
              <Mark size={17} />
            </span>
          ) : null}
          <span>{d ? `Download for ${d.label}` : "Download"}</span>
        </a>
        <button type="button" className="dl-more" aria-label="Other platforms" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={`transition-transform ${open ? "rotate-180" : ""}`}>
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
      </div>
      {open && (
        <div className="dl-menu" role="menu">
          {ORDER.map((k) => {
            const M = MARKS[k];
            const item = DOWNLOADS[k];
            return (
              <a key={k} role="menuitem" href={item.href} className="dl-item" onClick={() => setOpen(false)}>
                <M size={18} className="text-hi" />
                <span className="flex min-w-0 flex-col text-left">
                  <span className="text-[14px] font-medium text-hi">{item.label}</span>
                  <span className="truncate text-[12px] text-mut">{item.note}</span>
                </span>
              </a>
            );
          })}
        </div>
      )}
    </div>
  );
}
