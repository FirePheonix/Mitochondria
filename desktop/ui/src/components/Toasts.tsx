import { useStore } from "../lib/store";

export function Toasts() {
  const { toasts, dismissToast } = useStore();
  return (
    <div className="pointer-events-none fixed bottom-4 left-1/2 z-[60] flex -translate-x-1/2 flex-col items-center gap-2" aria-live="polite">
      {toasts.map((t) => (
        <button key={t.id} type="button" onClick={() => dismissToast(t.id)}
          className={`fade-in pointer-events-auto max-w-[520px] rounded-lg px-3.5 py-2 text-left text-sm shadow-[var(--shadow)] ${t.error ? "bg-surface text-bad" : "bg-ink text-on-ink"}`}>
          {t.text}
        </button>
      ))}
    </div>
  );
}
