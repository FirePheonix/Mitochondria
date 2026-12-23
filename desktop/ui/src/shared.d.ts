// Types for the shared plain-JS modules that have no .d.ts of their own.

declare module "@shared/loom.js" {
  export interface LoomIo {
    getJson(path: string): Promise<any>;
    onEvent?(cb: (ev: any) => void): () => void;
    mountTerminal?(el: HTMLElement, job: { id: string }): () => void;
  }
  export function mountLoom(root: HTMLElement, io: LoomIo): () => void;
}

declare module "@shared/terminal.js" {
  export function mountTerminal(
    el: HTMLElement,
    opts: {
      jobId: string;
      io: {
        getJson(path: string): Promise<any>;
        postJson(path: string, body: unknown): Promise<any>;
        /** The clipboard, where the page's own isn't allowed. */
        copy?(text: string): Promise<void>;
        paste?(): Promise<string>;
      };
      theme?: Record<string, string>;
      fontSize?: number;
      autoFocus?: boolean;
    },
  ): () => void;
}

declare module "@shared/memory-bar.js" {}

declare module "*.svg" {
  const src: string;
  export default src;
}

interface MitoMemorySegment { label: string; mb: number; kind: string; over?: boolean }
interface MitoMemoryBar {
  segments(device: unknown, jobs: unknown[]): MitoMemorySegment[] & { over?: boolean };
  renderMemoryBar(el: HTMLElement, segs: MitoMemorySegment[], opts?: { device?: unknown }): void;
  jobLine(job: unknown): string;
  jobLabel(job: unknown): string;
  summary(device: unknown, segs: MitoMemorySegment[]): string;
  fmt(mb: number): string;
}
// eslint-disable-next-line no-var
declare var MitoMemoryBar: MitoMemoryBar | undefined;
