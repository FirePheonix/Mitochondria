"use client";

import { Download } from "./icons";
import { DOWNLOADS } from "@/lib/site";
import { useOs } from "@/lib/use-os";

/** The hero's main button: the installer for the visitor's own OS. */
export function OsDownload() {
  const os = useOs();
  const d = os ? DOWNLOADS[os] : null;
  return (
    <a className="btn lg primary" href={d ? d.href : "#download"}>
      <Download className="size-4" />
      <span>{d ? `Download for ${d.label}` : "Download"}</span>
    </a>
  );
}
