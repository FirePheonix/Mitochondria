// Mitochondria shared: terminal text with escape codes -> lines of styled spans.
// No DOM. Handles SGR colours (16, 256, truecolour), bold/dim/italic/underline,
// \r overwrites, \b, tabs and line erase (ESC[K). Every other CSI and OSC
// sequence is dropped.

const BASE16 = [
  "#000000", "#cd3131", "#0dbc79", "#e5e510", "#2472c8", "#bc3fbc", "#11a8cd", "#e5e5e5",
  "#666666", "#f14c4c", "#23d18b", "#f5f543", "#3b8eea", "#d670d6", "#29b8db", "#ffffff",
];

function xterm256(n) {
  if (n < 16) return BASE16[n];
  if (n < 232) {
    n -= 16;
    const lv = [0, 95, 135, 175, 215, 255];
    const c = [lv[Math.floor(n / 36)], lv[Math.floor(n / 6) % 6], lv[n % 6]];
    return "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
  }
  const g = 8 + (n - 232) * 10;
  const h = g.toString(16).padStart(2, "0");
  return `#${h}${h}${h}`;
}

const fresh = () => ({ fg: null, bg: null, bold: false, dim: false, italic: false, underline: false });

function sgr(style, params) {
  if (!params.length) params = [0];
  for (let i = 0; i < params.length; i++) {
    const p = params[i];
    if (p === 0) Object.assign(style, fresh());
    else if (p === 1) style.bold = true;
    else if (p === 2) style.dim = true;
    else if (p === 3) style.italic = true;
    else if (p === 4) style.underline = true;
    else if (p === 22) { style.bold = false; style.dim = false; }
    else if (p === 23) style.italic = false;
    else if (p === 24) style.underline = false;
    else if (p === 7) { const f = style.fg; style.fg = style.bg ?? "#111111"; style.bg = f ?? "#e5e5e5"; }
    else if (p >= 30 && p <= 37) style.fg = BASE16[p - 30];
    else if (p >= 90 && p <= 97) style.fg = BASE16[p - 90 + 8];
    else if (p >= 40 && p <= 47) style.bg = BASE16[p - 40];
    else if (p >= 100 && p <= 107) style.bg = BASE16[p - 100 + 8];
    else if (p === 39) style.fg = null;
    else if (p === 49) style.bg = null;
    else if (p === 38 || p === 48) {
      const key = p === 38 ? "fg" : "bg";
      if (params[i + 1] === 5 && params[i + 2] != null) { style[key] = xterm256(Math.min(255, params[i + 2])); i += 2; }
      else if (params[i + 1] === 2 && params.length >= i + 5) {
        const [r, g, b] = params.slice(i + 2, i + 5).map((v) => Math.max(0, Math.min(255, v | 0)));
        style[key] = "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
        i += 4;
      }
    }
  }
}

const sameStyle = (a, b) =>
  a.fg === b.fg && a.bg === b.bg && a.bold === b.bold && a.dim === b.dim && a.italic === b.italic && a.underline === b.underline;

/** @returns {{text:string, fg:string|null, bg:string|null, bold:boolean, dim:boolean, italic:boolean, underline:boolean}[][]} */
export function ansiToSpans(text) {
  const lines = [];
  let cells = []; // { ch, s } per column
  let col = 0;
  const style = fresh();

  const put = (ch) => {
    const cell = { ch, s: { ...style } };
    if (col < cells.length) cells[col] = cell;
    else {
      while (cells.length < col) cells.push({ ch: " ", s: fresh() });
      cells.push(cell);
    }
    col++;
  };
  const endLine = () => {
    lines.push(cells);
    cells = [];
    col = 0;
  };

  const s = String(text ?? "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "\x1b") {
      const n = s[i + 1];
      if (n === "[") {
        let j = i + 2;
        while (j < s.length && !(s.charCodeAt(j) >= 0x40 && s.charCodeAt(j) <= 0x7e)) j++;
        const body = s.slice(i + 2, j);
        const fin = s[j];
        const nums = body.replace(/[?<>=!]/g, "").split(/[;:]/).map((x) => (x === "" ? 0 : parseInt(x, 10) || 0));
        if (fin === "m" && !/^[?<>=!]/.test(body)) sgr(style, body === "" ? [] : nums);
        else if (fin === "K") {
          const m = nums[0] || 0;
          if (m === 0) cells.length = Math.min(cells.length, col);
          else if (m === 1) for (let k = 0; k < Math.min(col, cells.length); k++) cells[k] = { ch: " ", s: fresh() };
          else cells = [];
        } else if (fin === "G") col = Math.max(0, (nums[0] || 1) - 1);
        else if (fin === "C") col += nums[0] || 1;
        else if (fin === "D") col = Math.max(0, col - (nums[0] || 1));
        i = j; // other CSI (cursor moves, modes, ...) dropped
      } else if (n === "]") {
        let j = i + 2;
        while (j < s.length && s[j] !== "\x07" && !(s[j] === "\x1b" && s[j + 1] === "\\")) j++;
        i = s[j] === "\x1b" ? j + 1 : j;
      } else if (n === "(" || n === ")" || n === "#") i += 2; // charset selection
      else i += 1; // two-byte escape
      continue;
    }
    if (c === "\n") endLine();
    else if (c === "\r") col = 0;
    else if (c === "\b") col = Math.max(0, col - 1);
    else if (c === "\t") { const to = (Math.floor(col / 8) + 1) * 8; while (col < to) put(" "); }
    else if (c < " " || c === "\x7f") continue; // other control characters
    else put(c);
  }
  if (cells.length) lines.push(cells);

  return lines.map((row) => {
    const spans = [];
    for (const { ch, s: st } of row) {
      const last = spans[spans.length - 1];
      if (last && sameStyle(last, st)) last.text += ch;
      else spans.push({ text: ch, ...st });
    }
    return spans;
  });
}
