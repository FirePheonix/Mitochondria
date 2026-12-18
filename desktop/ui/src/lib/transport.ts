// One transport for every shell: Electron exposes window.mito.invoke, Tauri
// exposes window.__TAURI__.core.invoke. A mock (for design work without a
// backend) is used with ?mock in the URL or VITE_MOCK=1 at build time.

type Invoke = (cmd: string, args?: object) => Promise<unknown>;

declare global {
  interface Window {
    mito?: { invoke: Invoke };
    __TAURI__?: { core: { invoke: Invoke } };
  }
}

export const isMock = (() => {
  if (import.meta.env.VITE_MOCK === "1") return true;
  try {
    return new URLSearchParams(window.location.search).has("mock");
  } catch {
    return false;
  }
})();

let mockInvoke: Promise<Invoke> | null = null;

export const invoke = async <T = unknown>(cmd: string, args?: object): Promise<T> => {
  if (isMock) {
    mockInvoke ??= import("./mock").then((m) => m.mockInvoke);
    return (await (await mockInvoke)(cmd, args)) as T;
  }
  if (window.mito) return (await window.mito.invoke(cmd, args)) as T;
  if (window.__TAURI__) return (await window.__TAURI__.core.invoke(cmd, args)) as T;
  throw new Error("Mitochondria is not available here. Open this page in the Mitochondria app.");
};

export const errorText = (e: unknown): string => {
  const raw = e instanceof Error ? e.message : typeof e === "string" ? e : JSON.stringify(e);
  // Electron wraps remote errors as "Error invoking remote method 'x': Error: message".
  return raw.replace(/^Error invoking remote method '[^']*': (Error: )?/, "");
};
