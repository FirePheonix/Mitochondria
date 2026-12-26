// What the terminal's input bar sends, as plain logic.

/** The keys offered next to the text field, and what each sends. */
export const TERMINAL_KEYS: { label: string; data: string }[] = [
  { label: "Enter", data: "\r" },
  { label: "↑", data: "\x1b[A" },
  { label: "↓", data: "\x1b[B" },
  { label: "Esc", data: "\x1b" },
  { label: "Tab", data: "\t" },
  { label: "Ctrl-C", data: "\x03" },
];

/** How long after the text Enter follows. */
export const ENTER_AFTER_MS = 150;

/**
 * A line as the pieces to send: the text, then Enter on its own. Sent as one,
 * programs such as Claude Code take it for a paste, and the Enter in it for a
 * line break, so a pasted sign-in code was never submitted.
 */
export const lineParts = (text: string): string[] => (text ? [text, "\r"] : ["\r"]);

/** Clipboard text for the field: a copied code often brings a line break along. */
export const cleanPaste = (text: string): string => text.replace(/^\s+|\s+$/g, "").replace(/\r?\n/g, " ");
