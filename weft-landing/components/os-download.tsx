"use client";

import { useState } from "react";
import { DOWNLOADS, MORE_DOWNLOADS, type OsKey } from "@/lib/site";
import { useOs } from "@/lib/use-os";
import { MARKS } from "./platform-marks";

const DESKTOPS: OsKey[] = ["windows", "mac", "linux"];

/**
 * The hero's downloads: the installer for the visitor's own system, the two
 * other desktop systems beside it, and a "+n" that slides open the rest
 * (Linux packages, Android).
 */
export function OsDownload() {
  const os = useOs();
  const [open, setOpen] = useState(false);
  const d = os ? DOWNLOADS[os] : null;
  const Mark = os ? MARKS[os] : null;
  // Before the system is known (server render), assume Windows like the button does.
  const others = DESKTOPS.filter((k) => k !== (os ?? "windows")).slice(0, 2);
  const more = MORE_DOWNLOADS.filter((m) => !(os === "android" && m.os === "android"));

  return (
    <div className="dl-row">
      <a className="dl-split dl-main" href={d ? d.href : "#download"}>
        {Mark ? <Mark size={18} /> : null}
        <span>{d ? `Download for ${d.label}` : "Download"}</span>
      </a>
      {others.map((k) => {
        const M = MARKS[k];
        return (
          <a key={k} className="os-pill os-icon" href={DOWNLOADS[k].href} title={`Download for ${DOWNLOADS[k].label}`} aria-label={`Download for ${DOWNLOADS[k].label}`}>
            <M size={20} />
          </a>
        );
      })}
      <button
        type="button"
        className="os-pill os-more"
        aria-expanded={open}
        aria-controls="more-downloads"
        aria-label={open ? "Fewer downloads" : `${more.length} more downloads: ${more.map((m) => m.label).join(", ")}`}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="os-more-plus" aria-hidden>
          +
        </span>
        <span className="os-more-n" aria-hidden>
          {more.length}
        </span>
      </button>
      <div className="dl-extra" data-open={open} id="more-downloads">
        <div>
          {more.map((m, i) => {
            const M = MARKS[m.os];
            return (
              <a key={m.key} className="os-pill" href={m.href} title={m.note} tabIndex={open ? 0 : -1} style={{ ["--i" as string]: i }}>
                <M size={17} />
                <span className="flex flex-col items-start leading-tight">
                  <span>{m.label}</span>
                  <span className="text-[11.5px] font-normal text-mut">{m.note}</span>
                </span>
              </a>
            );
          })}
        </div>
      </div>
    </div>
  );
}
