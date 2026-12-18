/* Platform marks in colour, for the hero and the download menu. Apple's mark
   is monochrome by design, so it takes the text colour (white on a dark
   button, ink elsewhere). */

type P = { className?: string; size?: number };

export function WindowsMark({ className = "", size = 16 }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className={className}>
      <path fill="#1a8ce8" d="M2.5 2.5h9v9h-9zM12.5 2.5h9v9h-9zM2.5 12.5h9v9h-9zM12.5 12.5h9v9h-9z" />
    </svg>
  );
}

export function AppleMark({ className = "", size = 16 }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden className={className}>
      <path d="M16.37 12.6c-.02-2.3 1.88-3.4 1.96-3.46-1.07-1.56-2.73-1.78-3.32-1.8-1.41-.14-2.76.83-3.48.83-.72 0-1.82-.81-3-.79-1.54.02-2.97.9-3.76 2.28-1.6 2.78-.41 6.9 1.15 9.16.76 1.1 1.67 2.34 2.86 2.3 1.15-.05 1.58-.74 2.97-.74 1.38 0 1.77.74 2.98.72 1.23-.02 2.01-1.12 2.76-2.23.87-1.28 1.23-2.52 1.25-2.58-.03-.01-2.4-.92-2.42-3.65ZM14.1 5.86c.63-.77 1.06-1.83.94-2.9-.91.04-2.02.61-2.67 1.38-.59.68-1.1 1.77-.96 2.81 1.02.08 2.05-.52 2.69-1.29Z" />
    </svg>
  );
}

/** Tux, simplified: black body, white belly, yellow beak and feet. */
export function LinuxMark({ className = "", size = 16 }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className={className}>
      <ellipse cx="12" cy="12.6" rx="6.6" ry="9.2" fill="#1d1d1f" />
      <ellipse cx="12" cy="15.2" rx="4.4" ry="5.9" fill="#f7f6f1" />
      <circle cx="10.2" cy="7.6" r="1.25" fill="#fff" />
      <circle cx="13.8" cy="7.6" r="1.25" fill="#fff" />
      <circle cx="10.4" cy="7.8" r=".55" fill="#1d1d1f" />
      <circle cx="13.6" cy="7.8" r=".55" fill="#1d1d1f" />
      <ellipse cx="12" cy="10" rx="1.9" ry="1.05" fill="#f6b40e" />
      <ellipse cx="8.3" cy="21.4" rx="2.7" ry="1.3" fill="#f6b40e" />
      <ellipse cx="15.7" cy="21.4" rx="2.7" ry="1.3" fill="#f6b40e" />
    </svg>
  );
}

export function AndroidMark({ className = "", size = 16 }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className={className}>
      <path d="M7.6 8.6 5.9 5.9M16.4 8.6l1.7-2.7" stroke="#34c77b" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M3.5 17a8.5 8.5 0 0 1 17 0v.5h-17V17Z" fill="#34c77b" />
      <circle cx="8.7" cy="13.4" r="1.05" fill="#fff" />
      <circle cx="15.3" cy="13.4" r="1.05" fill="#fff" />
    </svg>
  );
}

export const MARKS = { windows: WindowsMark, mac: AppleMark, linux: LinuxMark, android: AndroidMark };
