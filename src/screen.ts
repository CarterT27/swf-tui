/** A grid of styled cells, serialized to ANSI one line at a time. */

export interface Style {
  fg?: string; // "#rrggbb"
  bg?: string;
  bold?: boolean;
  dim?: boolean;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const LIGHT = { tl: "╭", tr: "╮", bl: "╰", br: "╯", h: "─", v: "│" };
const HEAVY = { tl: "┏", tr: "┓", bl: "┗", br: "┛", h: "━", v: "┃" };

function rgb(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255};${(n >> 8) & 255};${n & 255}`;
}

function sgr(st: Style | undefined): string {
  let s = "\x1b[0";
  if (st) {
    if (st.bold) s += ";1";
    if (st.dim) s += ";2";
    if (st.fg) s += `;38;2;${rgb(st.fg)}`;
    if (st.bg) s += `;48;2;${rgb(st.bg)}`;
  }
  return s + "m";
}

export class Screen {
  readonly w: number;
  readonly h: number;
  private chars: string[];
  private styles: (Style | undefined)[];

  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.chars = new Array(w * h).fill(" ");
    this.styles = new Array(w * h).fill(undefined);
  }

  /** Write text at (x, y); returns the x after the last character. */
  text(x: number, y: number, str: string, style?: Style): number {
    if (y < 0 || y >= this.h) return x + [...str].length;
    for (const ch of str) {
      if (x >= 0 && x < this.w) {
        this.chars[y * this.w + x] = ch;
        this.styles[y * this.w + x] = style;
      }
      x++;
    }
    return x;
  }

  /** Text centered horizontally within [x, x + w). */
  center(x: number, w: number, y: number, str: string, style?: Style): void {
    this.text(x + Math.floor((w - [...str].length) / 2), y, str, style);
  }

  box(r: Rect, style?: Style, heavy = false): void {
    const b = heavy ? HEAVY : LIGHT;
    const { x, y, w, h } = r;
    this.text(x, y, b.tl + b.h.repeat(w - 2) + b.tr, style);
    for (let i = 1; i < h - 1; i++) {
      this.text(x, y + i, b.v, style);
      this.text(x + w - 1, y + i, b.v, style);
    }
    this.text(x, y + h - 1, b.bl + b.h.repeat(w - 2) + b.br, style);
  }

  lines(): string[] {
    const out: string[] = [];
    for (let y = 0; y < this.h; y++) {
      let line = "";
      let prev: Style | undefined | null = null;
      for (let x = 0; x < this.w; x++) {
        const st = this.styles[y * this.w + x];
        if (st !== prev) {
          line += sgr(st);
          prev = st;
        }
        line += this.chars[y * this.w + x];
      }
      out.push(line + "\x1b[0m");
    }
    return out;
  }
}
