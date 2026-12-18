import {
  AlertCircle, ChevronDown, ChevronRight, CircleAlert, CircleCheck, CircleDashed, CirclePause, CircleX, LoaderCircle, X,
} from "lucide-react";
import { useEffect, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { stateLabel } from "../lib/format";

const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(" ");

// ----- buttons ---------------------------------------------------------------

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger"; size?: "sm" | "md" | "lg" };
export function Button({ variant = "secondary", size = "md", className, ...p }: BtnProps) {
  const v = {
    primary: "g-primary border border-transparent",
    secondary: "g-btn border border-line-strong",
    ghost: "border border-transparent hover:bg-hover text-muted hover:text-ink",
    danger: "g-btn border border-line-strong text-bad",
  }[variant];
  const s = { sm: "h-6 px-2 text-xs gap-1", md: "h-7 px-2.5 text-sm gap-1.5", lg: "h-9 px-4 text-base gap-2" }[size];
  return <button type="button" {...p} className={cx("inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-md font-medium transition-colors disabled:pointer-events-none disabled:opacity-45", v, s, className)} />;
}

export function IconButton({ label, className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return <button type="button" aria-label={label} title={label} {...p} className={cx("inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-hover hover:text-ink disabled:opacity-45", className)} />;
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="inline-flex h-4 min-w-4 items-center justify-center rounded-sm border border-line-strong px-1 font-sans text-[10px] text-faint">{children}</kbd>;
}

// ----- chips and dots ------------------------------------------------------------

export function Chip({ children, className, title }: { children: ReactNode; className?: string; title?: string }) {
  return <span title={title} className={cx("inline-flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-chip px-1.5 text-xs text-muted", className)}>{children}</span>;
}

const TONE: Record<string, string> = { green: "bg-ok", gray: "bg-faint", violet: "bg-violet", orange: "bg-orange", red: "bg-bad", blue: "bg-info", amber: "bg-warn" };
export function Dot({ tone, pulse }: { tone: keyof typeof TONE; pulse?: boolean }) {
  return <span className={cx("inline-block size-1.5 shrink-0 rounded-full", TONE[tone], pulse && "pulse")} />;
}

export function StateIcon({ state, size = 14 }: { state: string; size?: number }) {
  const p = { size, strokeWidth: 2, "aria-label": stateLabel(state) };
  switch (state) {
    case "queued": return <CircleDashed {...p} className="text-warn" />;
    case "assigned":
    case "running": return <LoaderCircle {...p} className="animate-spin text-info" />;
    case "paused": return <CirclePause {...p} className="text-violet" />;
    case "orphaned": return <CircleAlert {...p} className="text-orange" />;
    case "succeeded": return <CircleCheck {...p} className="text-ok" />;
    case "cancelled": return <CircleX {...p} className="text-faint" />;
    default: return <CircleX {...p} className="text-bad" />;
  }
}

export function StateChip({ state }: { state: string }) {
  return <span className="inline-flex items-center gap-1.5 text-sm"><StateIcon state={state} />{stateLabel(state)}</span>;
}

// ----- form fields -------------------------------------------------------------

const field = "w-full rounded-md border border-line-strong bg-surface px-2.5 text-base placeholder:text-faint focus:border-ink focus:outline-none";
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(field, "h-8", p.className)} />;
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={cx(field, "min-h-20 resize-y py-1.5", p.className)} />;
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cx(field, "h-8 pr-6", p.className)} />;

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-muted">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-faint">{hint}</span>}
    </label>
  );
}

export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      className={cx("relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:opacity-45", on ? "g-primary" : "bg-line-strong")}>
      <span className={cx("absolute top-0.5 size-4 rounded-full bg-canvas transition-all", on ? "left-[18px]" : "left-0.5")} />
    </button>
  );
}

export function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { id: T; label: ReactNode; title?: string }[] }) {
  return (
    <div role="tablist" className="inline-flex h-7 items-center rounded-md border border-line bg-raised p-0.5">
      {options.map((o) => (
        <button key={o.id} type="button" role="tab" aria-selected={value === o.id} title={o.title} onClick={() => onChange(o.id)}
          className={cx("inline-flex h-6 items-center gap-1.5 rounded-[5px] px-2 text-sm", value === o.id ? "g-overlay font-medium shadow-[0_0_0_1px_var(--line),var(--edge)]" : "text-muted hover:text-ink")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (v: T) => void; tabs: { id: T; label: string }[] }) {
  return (
    <div role="tablist" className="flex h-9 items-end gap-4 border-b border-line px-4">
      {tabs.map((t) => (
        <button key={t.id} type="button" role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}
          className={cx("-mb-px h-9 border-b-2 text-sm", value === t.id ? "border-ink font-medium text-ink" : "border-transparent text-muted hover:text-ink")}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

// ----- list group header: label, count, then a dotted lead to the edge -------------

export function GroupHeader({ icon, label, count, collapsed, onToggle }: { icon?: ReactNode; label: ReactNode; count: number; collapsed?: boolean; onToggle?: () => void }) {
  const inner = (
    <>
      {onToggle && (collapsed ? <ChevronRight size={13} className="text-faint" /> : <ChevronDown size={13} className="text-faint" />)}
      {icon}<span className="font-medium">{label}</span><span className="pill">{count}</span><span className="dot-rule ml-1" />
    </>
  );
  const cls = "sticky top-0 z-10 flex h-9 w-full items-center gap-2 border-b border-line g-head px-4 text-left text-sm";
  return onToggle ? <button type="button" onClick={onToggle} aria-expanded={!collapsed} className={cls}>{inner}</button> : <div className={cls}>{inner}</div>;
}

// ----- layout bits ---------------------------------------------------------------

export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center px-6 py-16 text-center">
      {icon && <div className="mb-3 flex size-10 items-center justify-center rounded-lg border border-line text-muted">{icon}</div>}
      <h3 className="text-lg font-semibold">{title}</h3>
      {children && <p className="mt-1 text-muted">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Banner({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "error" }) {
  return (
    <div className={cx("flex items-start gap-2 rounded-lg border px-3 py-2 text-sm", tone === "error" ? "border-bad/40 text-bad" : "border-line text-muted")}>
      <AlertCircle size={14} className="mt-0.5 shrink-0" />
      <div>{children}</div>
    </div>
  );
}

export function Card({ title, hint, children, className }: { title?: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <section className={cx("rounded-lg border border-line g-surface", className)}>
      {title && (
        <header className="border-b border-line px-4 py-2.5">
          <h3 className="text-base font-semibold">{title}</h3>
          {hint && <p className="text-xs text-faint">{hint}</p>}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Row({ title, hint, children }: { title: ReactNode; hint?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <div className="font-medium">{title}</div>
        {hint && <div className="text-xs text-muted">{hint}</div>}
      </div>
      {children && <div className="shrink-0">{children}</div>}
    </div>
  );
}

export function Kv({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-2 text-sm">
      {rows.filter(([, v]) => v != null && v !== false).map(([k, v]) => (
        <div key={k} className="contents"><dt className="text-faint">{k}</dt><dd className="min-w-0 break-words">{v}</dd></div>
      ))}
    </dl>
  );
}

export function Meter({ value, warn }: { value: number; warn?: boolean }) {
  return <div className="h-1 w-full overflow-hidden rounded-full bg-active"><i className={cx("block h-full rounded-full", warn ? "bg-orange" : "g-fill")} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} /></div>;
}

export function Avatar({ name, size = 22 }: { name: string; size?: number }) {
  const ini = name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "W";
  // A muted two-stop gradient picked from the name, so each network keeps its own colour.
  const hues = [[205, 235], [160, 190], [25, 5], [340, 315], [45, 25], [250, 280]];
  const [a, b] = hues[[...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % hues.length];
  return <span className="inline-flex shrink-0 items-center justify-center rounded-md font-semibold text-white" style={{ width: size, height: size, fontSize: size * 0.45, background: `linear-gradient(145deg, hsl(${a} 62% 58%), hsl(${b} 58% 38%))`, boxShadow: "inset 0 1px 0 rgb(255 255 255 / 0.28), 0 1px 2px rgb(0 0 0 / 0.25)", textShadow: "0 1px 1px rgb(0 0 0 / 0.25)" }}>{ini}</span>;
}

// ----- modal ----------------------------------------------------------------------

export function Modal({ title, onClose, children, width = 480, footer }: { title: string; onClose: () => void; children: ReactNode; width?: number; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const on = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", on, true);
    ref.current?.querySelector<HTMLElement>("input, textarea, select")?.focus();
    return () => window.removeEventListener("keydown", on, true);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 px-4 pt-[12vh]" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} style={{ width }} className="fade-in max-w-full rounded-xl g-overlay shadow-[var(--shadow)]">
        <div className="max-h-[76vh] overflow-auto rounded-xl">
          <header className="flex items-center justify-between px-5 pt-4">
            <h2 className="text-lg font-semibold">{title}</h2>
            <IconButton label="Close" onClick={onClose}><X size={15} /></IconButton>
          </header>
          <div className="px-5 py-4">{children}</div>
          {footer && <footer className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</footer>}
        </div>
      </div>
    </div>
  );
}
