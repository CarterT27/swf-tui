/**
 * Parser for terminal input: legacy keys, kitty keyboard protocol (CSI u),
 * SGR mouse events, and replies to capability queries.
 */

export interface KeyEvent {
  type: "key";
  /** A single character for printable keys, otherwise e.g. "escape", "enter", "up". */
  name: string;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
}

export interface MouseEvent {
  type: "mouse";
  /** 0-based cell coordinates. */
  x: number;
  y: number;
  button: number;
  action: "press" | "release" | "move" | "wheel";
}

export type ReplyEvent =
  | { type: "reply"; kind: "graphics"; ok: boolean }
  | { type: "reply"; kind: "kbd" }
  | { type: "reply"; kind: "da" }
  | { type: "reply"; kind: "cell"; w: number; h: number }
  | { type: "reply"; kind: "win"; w: number; h: number };

export type InputEvent = KeyEvent | MouseEvent | ReplyEvent;

const key = (name: string, mods: Partial<Omit<KeyEvent, "type" | "name">> = {}): KeyEvent => ({
  type: "key",
  name,
  ctrl: !!mods.ctrl,
  alt: !!mods.alt,
  shift: !!mods.shift,
});

const CSI_KEYS: Record<string, string> = {
  A: "up",
  B: "down",
  C: "right",
  D: "left",
  H: "home",
  F: "end",
  Z: "backtab",
};

const TILDE_KEYS: Record<string, string> = {
  "1": "home",
  "2": "insert",
  "3": "delete",
  "4": "end",
  "5": "pageup",
  "6": "pagedown",
  "7": "home",
  "8": "end",
};

const KITTY_CODES: Record<number, string> = {
  27: "escape",
  13: "enter",
  9: "tab",
  127: "backspace",
  8: "backspace",
};

function modsFrom(n: number) {
  const m = Math.max(0, n - 1);
  return { shift: !!(m & 1), alt: !!(m & 2), ctrl: !!(m & 4) };
}

export class InputParser {
  private pending = "";

  hasPending(): boolean {
    return this.pending.length > 0;
  }

  /** Called after a short timeout: a lone ESC that never got a follow-up is the Escape key. */
  flush(): InputEvent[] {
    const p = this.pending;
    this.pending = "";
    return p === "\x1b" ? [key("escape")] : [];
  }

  feed(data: string): InputEvent[] {
    const s = this.pending + data;
    this.pending = "";
    const out: InputEvent[] = [];
    let i = 0;
    while (i < s.length) {
      if (s[i] !== "\x1b") {
        i = this.plain(s, i, out, false);
        continue;
      }
      if (i + 1 >= s.length) {
        this.pending = s.slice(i);
        break;
      }
      const nx = s[i + 1];
      if (nx === "[") {
        let j = i + 2;
        while (j < s.length) {
          const c = s.charCodeAt(j);
          if (c >= 0x40 && c <= 0x7e) break;
          j++;
        }
        if (j >= s.length) {
          this.pending = s.slice(i);
          break;
        }
        this.csi(s.slice(i + 2, j), s[j], out);
        i = j + 1;
      } else if (nx === "_" || nx === "P" || nx === "]") {
        // APC / DCS / OSC: terminated by ST (ESC \) or BEL
        let end = s.indexOf("\x1b\\", i + 2);
        let termLen = 2;
        const bel = s.indexOf("\x07", i + 2);
        if (bel >= 0 && (end < 0 || bel < end)) {
          end = bel;
          termLen = 1;
        }
        if (end < 0) {
          this.pending = s.slice(i);
          break;
        }
        const body = s.slice(i + 2, end);
        if (nx === "_" && body.startsWith("G")) {
          out.push({ type: "reply", kind: "graphics", ok: /;OK$/.test(body) });
        }
        i = end + termLen;
      } else if (nx === "O") {
        if (i + 2 >= s.length) {
          this.pending = s.slice(i);
          break;
        }
        const name = CSI_KEYS[s[i + 2]];
        if (name) out.push(key(name));
        i += 3;
      } else if (nx === "\x1b") {
        out.push(key("escape"));
        i += 1;
      } else {
        i = this.plain(s, i + 1, out, true);
      }
    }
    return out;
  }

  private plain(s: string, i: number, out: InputEvent[], alt: boolean): number {
    const cp = s.codePointAt(i)!;
    const len = cp > 0xffff ? 2 : 1;
    if (cp === 13 || cp === 10) out.push(key("enter", { alt }));
    else if (cp === 9) out.push(key("tab", { alt }));
    else if (cp === 127 || cp === 8) out.push(key("backspace", { alt }));
    else if (cp === 0) out.push(key(" ", { ctrl: true, alt }));
    else if (cp < 32) out.push(key(String.fromCharCode(cp + 96), { ctrl: true, alt }));
    else {
      const ch = String.fromCodePoint(cp);
      out.push(key(ch, { alt, shift: ch !== ch.toLowerCase() }));
    }
    return i + len;
  }

  private csi(params: string, final: string, out: InputEvent[]): void {
    if (final === "u") {
      if (params.startsWith("?")) {
        out.push({ type: "reply", kind: "kbd" });
        return;
      }
      const [codePart = "", modPart = "1"] = params.split(";");
      const code = parseInt(codePart.split(":")[0], 10);
      const [modStr, eventType] = modPart.split(":");
      if (eventType === "3") return; // key release
      if (!Number.isFinite(code)) return;
      const mods = modsFrom(parseInt(modStr || "1", 10));
      const name = KITTY_CODES[code] ?? (code >= 57344 && code <= 63743 ? "" : String.fromCodePoint(code));
      if (name) out.push(key(name, mods));
      return;
    }
    if (final === "c" && params.startsWith("?")) {
      out.push({ type: "reply", kind: "da" });
      return;
    }
    if (final === "t") {
      const [kind, h, w] = params.split(";").map((n) => parseInt(n, 10));
      if (kind === 6 && h > 0 && w > 0) out.push({ type: "reply", kind: "cell", w, h });
      if (kind === 4 && h > 0 && w > 0) out.push({ type: "reply", kind: "win", w, h });
      return;
    }
    if ((final === "M" || final === "m") && params.startsWith("<")) {
      const [b, x, y] = params.slice(1).split(";").map((n) => parseInt(n, 10));
      const action: MouseEvent["action"] =
        b & 64 ? "wheel" : b & 32 ? "move" : final === "M" ? "press" : "release";
      out.push({ type: "mouse", x: x - 1, y: y - 1, button: b & 3, action });
      return;
    }
    const parts = params.split(";");
    const mods = modsFrom(parseInt(parts[1] ?? "1", 10));
    if (final === "~") {
      const name = TILDE_KEYS[parts[0]];
      if (name) out.push(key(name, mods));
      return;
    }
    const name = CSI_KEYS[final];
    if (name) out.push(key(name, final === "Z" ? { ...mods, shift: true } : mods));
  }
}
