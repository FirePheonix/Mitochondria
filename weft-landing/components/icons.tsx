import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement>;
const base = {
  width: 16,
  height: 16,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

export const Arrow = (p: P) => (
  <svg {...base} {...p}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);
export const Download = (p: P) => (
  <svg {...base} {...p}>
    <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
  </svg>
);
export const Check = (p: P) => (
  <svg {...base} {...p}>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
);
export const Github = (p: P) => (
  <svg width={16} height={16} viewBox="0 0 24 24" fill="currentColor" aria-hidden {...p}>
    <path d="M12 .5C5.65.5.5 5.65.5 12a11.5 11.5 0 0 0 7.86 10.92c.58.1.79-.25.79-.56v-2c-3.2.7-3.87-1.37-3.87-1.37-.53-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.38-5.26 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
  </svg>
);
export const Laptop = (p: P) => (
  <svg {...base} {...p}>
    <rect x="4" y="5" width="16" height="11" rx="1.5" />
    <path d="M2 19h20" />
  </svg>
);
export const Desktop = (p: P) => (
  <svg {...base} {...p}>
    <rect x="3" y="4" width="18" height="12" rx="1.5" />
    <path d="M9 20h6M12 16v4" />
  </svg>
);
export const Phone = (p: P) => (
  <svg {...base} {...p}>
    <rect x="7" y="2.5" width="10" height="19" rx="2" />
    <path d="M11 18.5h2" />
  </svg>
);
export const Terminal = (p: P) => (
  <svg {...base} {...p}>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M7 9l3 3-3 3M12.5 15H17" />
  </svg>
);
export const Layers = (p: P) => (
  <svg {...base} {...p}>
    <path d="M12 3l9 5-9 5-9-5 9-5Z" />
    <path d="M3 13l9 5 9-5" />
  </svg>
);
export const Gauge = (p: P) => (
  <svg {...base} {...p}>
    <path d="M4 18a8 8 0 1 1 16 0" />
    <path d="M12 18l4-6" />
  </svg>
);
export const Shield = (p: P) => (
  <svg {...base} {...p}>
    <path d="M12 3l7 3v6c0 4.5-3 7.6-7 9-4-1.4-7-4.5-7-9V6l7-3Z" />
  </svg>
);
export const Refresh = (p: P) => (
  <svg {...base} {...p}>
    <path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5" />
  </svg>
);
export const Battery = (p: P) => (
  <svg {...base} {...p}>
    <rect x="3" y="7" width="16" height="10" rx="2" />
    <path d="M22 11v2M6 10v4M9 10v4" />
  </svg>
);
export const Branch = (p: P) => (
  <svg {...base} {...p}>
    <circle cx="6" cy="5" r="2" />
    <circle cx="6" cy="19" r="2" />
    <circle cx="18" cy="8" r="2" />
    <path d="M6 7v10M18 10c0 4-6 3-11 7" />
  </svg>
);
export const Clock = (p: P) => (
  <svg {...base} {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </svg>
);
export const Broom = (p: P) => (
  <svg {...base} {...p}>
    <path d="M14 4l6 6M12 10l2 2M4 20c1-4 3-7 7-9l2 2c-2 4-5 6-9 7Z" />
  </svg>
);
export const Plug = (p: P) => (
  <svg {...base} {...p}>
    <path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0V8ZM12 17v4" />
  </svg>
);
export const Eye = (p: P) => (
  <svg {...base} {...p}>
    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

export const Apple = (p: P) => (
  <svg width={16} height={16} viewBox="0 0 24 24" fill="currentColor" aria-hidden {...p}>
    <path d="M16.37 12.6c-.02-2.3 1.88-3.4 1.96-3.46-1.07-1.56-2.73-1.78-3.32-1.8-1.41-.14-2.76.83-3.48.83-.72 0-1.82-.81-3-.79-1.54.02-2.97.9-3.76 2.28-1.6 2.78-.41 6.9 1.15 9.16.76 1.1 1.67 2.34 2.86 2.3 1.15-.05 1.58-.74 2.97-.74 1.38 0 1.77.74 2.98.72 1.23-.02 2.01-1.12 2.76-2.23.87-1.28 1.23-2.52 1.25-2.58-.03-.01-2.4-.92-2.42-3.65ZM14.1 5.86c.63-.77 1.06-1.83.94-2.9-.91.04-2.02.61-2.67 1.38-.59.68-1.1 1.77-.96 2.81 1.02.08 2.05-.52 2.69-1.29Z" />
  </svg>
);
export const Windows = (p: P) => (
  <svg width={16} height={16} viewBox="0 0 24 24" fill="currentColor" aria-hidden {...p}>
    <path d="M3 5.3l7.4-1v7.2H3V5.3Zm8.3-1.1L21 3v8.5h-9.7V4.2ZM3 12.5h7.4v7.2L3 18.7v-6.2Zm8.3 0H21V21l-9.7-1.3v-7.2Z" />
  </svg>
);
export const Linux = (p: P) => (
  <svg {...base} {...p}>
    <path d="M12 3c-2.2 0-3.5 1.8-3.5 4.2 0 1.6.2 2.6-.9 4.3C6.4 13.3 5 15.4 5 17.6c0 .9.3 1.5.8 1.9M12 3c2.2 0 3.5 1.8 3.5 4.2 0 1.6-.2 2.6.9 4.3 1.2 1.8 2.6 3.9 2.6 6.1 0 .9-.3 1.5-.8 1.9" />
    <path d="M7 20.5c1.5.6 3 .2 3.6-.9M17 20.5c-1.5.6-3 .2-3.6-.9M10.6 19.6h2.8" />
    <circle cx="10.5" cy="7.5" r=".6" fill="currentColor" />
    <circle cx="13.5" cy="7.5" r=".6" fill="currentColor" />
  </svg>
);
export const Android = (p: P) => (
  <svg {...base} {...p}>
    <path d="M5 16a7 7 0 0 1 14 0v1H5v-1Z" />
    <path d="M7.5 9.5 6 7M16.5 9.5 18 7" />
    <circle cx="9.5" cy="13" r=".6" fill="currentColor" />
    <circle cx="14.5" cy="13" r=".6" fill="currentColor" />
  </svg>
);

export function Logo({ className = "" }: { className?: string }) {
  // Three threads woven through one line: the weft.
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden>
      <path d="M3 7h18M3 12h18M3 17h18" stroke="currentColor" strokeOpacity=".35" strokeWidth="1.6" />
      <path
        d="M4 4.5c2.5 0 2.5 15 5.33 15s2.84-15 5.34-15 2.83 15 5.33 15"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}
