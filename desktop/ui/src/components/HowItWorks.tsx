import { PARTS, SCENES } from "../lib/anatomy";
import { Pixel } from "./Pixel";
import { Story } from "./Story";
import { Modal } from "./ui";

/* The whole analogy on one sheet: what each part of the cell is in
   Mitochondria, then the stories of how work moves. From Help → How it works. */
export function HowItWorks({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="How Mitochondria works" onClose={onClose} width={900}>
      <p className="max-w-[62ch] text-[13.5px] leading-relaxed text-muted">
        Mitochondria borrows its shape from biology. Your network is one cell: this laptop is its nucleus, every device you add is a cell of
        its own, and their spare compute is the ATP that powers your agents.
      </p>
      <div className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {/* The whole of it first, across the row; then its parts. */}
        {[...PARTS].sort((a, b) => (a.px === "mito" ? -1 : b.px === "mito" ? 1 : 0)).map((p) => (
          <div key={p.px} className={`anat-card ${p.px === "mito" ? "sm:col-span-2 lg:col-span-3" : ""}`}>
            <div className="anat-tile" style={{ "--tint": p.tint } as React.CSSProperties}><Pixel name={p.px} height={40} /></div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-[14px] font-semibold">{p.name}</span>
                <span className="font-mono text-[11px] text-faint">= {p.is}</span>
              </div>
              <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{p.text}</p>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        {SCENES.map((s) => (
          <figure key={s.id} className={`rounded-lg border border-line p-3 ${s.id === "fleet" ? "md:col-span-2" : ""}`}>
            <Story id={s.id} />
            <figcaption className="mt-2">
              <div className="text-[13.5px] font-medium">{s.title}</div>
              <p className="mt-1 text-[12px] leading-relaxed text-muted">{s.text}</p>
            </figcaption>
          </figure>
        ))}
      </div>
    </Modal>
  );
}
