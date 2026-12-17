export interface Span { text: string; fg: string | null; bg: string | null; bold: boolean; dim: boolean; italic: boolean; underline: boolean }
export function ansiToSpans(text: string): Span[][];
