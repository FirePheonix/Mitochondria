"use client";

import { useSyncExternalStore } from "react";
import type { OsKey } from "./site";

function detect(): OsKey {
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes("android")) return "android";
  if (ua.includes("mac")) return "mac";
  if (ua.includes("linux") || ua.includes("x11")) return "linux";
  return "windows";
}

const noop = () => () => {};

/** The visitor's OS, or null during server render and hydration. */
export function useOs(): OsKey | null {
  return useSyncExternalStore(noop, detect, () => null);
}
