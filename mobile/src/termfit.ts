// How big a terminal's text can be on a phone without lines wrapping.

/** A monospace character's width, as a share of the font size (Android's monospace). */
export const CHAR_WIDTH = 0.62;
/** The padding around the terminal's text, each side. */
export const TERM_PAD = 12;

/** The font size that fits `cols` characters across `width`, in quarter points between 5 and 12. */
export function fitFontSize(width: number, cols: number): number {
  if (width <= 0 || cols <= 0) return 12;
  return Math.max(5, Math.min(12, Math.floor(((width - TERM_PAD * 2) / (cols * CHAR_WIDTH)) * 4) / 4));
}
