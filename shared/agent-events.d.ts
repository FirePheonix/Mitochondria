// Types for agent-events.js (kept by hand; the phone app is TypeScript).

export type Entry =
  | { kind: "text"; text: string }
  | { kind: "call"; id: string; tool: string; title: string; input: Record<string, unknown> }
  | { kind: "result"; id: string; lines: string[]; more: number; error: boolean }
  | { kind: "diff"; file: string; lines: { op: "+" | "-" | " "; text: string }[]; more: number }
  | { kind: "raw"; text: string };

export interface Todo { text: string; done: boolean; active: boolean }
export interface FinalResult { text: string; cost_usd: number | null; turns: number; is_error: boolean; duration_ms: number | null }

export const FOLD_LINES: number;
export function callTitle(tool: string, input: unknown): string;

export class Transcript {
  version: number;
  push(text: string): void;
  pushRaw(text: string): void;
  entries(): Entry[];
  todos(): Todo[];
  result(): FinalResult | null;
  meta(): { model?: string; session?: string; cwd?: string; tools?: string[] };
  dropped(): number;
}

export interface TreeNode<J> { job: J | null; group: string | null; synthetic: boolean; children: TreeNode<J>[] }
export interface JobLike {
  id: string;
  created_ms?: number;
  state: string;
  spec?: { group?: string; parent?: string; name?: string; kind?: unknown };
}
export function buildTree<J extends JobLike>(jobs: J[]): TreeNode<J>[];
export function flattenTree<J>(roots: TreeNode<J>[]): { node: TreeNode<J>; depth: number; last: boolean }[];

export interface Adapter { name: string; detect(firstLines: string[]): boolean; Transcript: new () => Transcript }
export const adapters: Adapter[];
export function pickAdapter(firstLines: string[]): Adapter | null;

export class ThreadLog {
  after: number | null;
  tr: Transcript | null;
  A: Adapter | null;
  term: string;
  final: boolean;
  ver: number;
  ingest(c: { seq: number; stream: string; data: string }): boolean;
  finish(): void;
}

export const TERMINAL_STATES: Set<string>;
export function isLive(j: { state: string }): boolean;
export function jobLabel(j: { id?: string; spec?: { name?: string; kind?: unknown } }): string;
export function shortMs(ms?: number | null): string;
export function shortCount(n: number): string;
