import { Check, ChevronDown } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

/** A button that opens a small menu of single-choice options, such as a list's display filter. */
export function Dropdown<T extends string>({ icon, label, value, options, onChange, align = "left" }: {
  icon?: ReactNode; label: string; value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const on = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", on);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", on); document.removeEventListener("keydown", key); };
  }, [open]);
  const cur = options.find((o) => o.id === value);
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}
        className="inline-flex h-7 items-center gap-1.5 rounded-md border border-line px-2 text-sm text-muted hover:bg-hover hover:text-ink">
        {icon}<span>{label}</span>{cur && <span className="font-medium text-ink">{cur.label}</span>}<ChevronDown size={12} />
      </button>
      {open && (
        <div role="menu" className={`fade-in absolute top-8 z-30 min-w-[168px] rounded-lg bg-surface p-1 shadow-[var(--shadow)] ${align === "right" ? "right-0" : "left-0"}`}>
          {options.map((o) => (
            <button key={o.id} type="button" role="menuitemradio" aria-checked={o.id === value} onClick={() => { onChange(o.id); setOpen(false); }}
              className="flex h-7 w-full items-center gap-2 rounded-md px-2 text-left hover:bg-hover">
              <span className="w-3.5">{o.id === value && <Check size={13} />}</span>{o.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} spellCheck={false} aria-label={placeholder}
      className="h-7 w-44 rounded-md border border-line bg-transparent px-2 text-sm placeholder:text-faint focus:border-ink focus:outline-none" />
  );
}
