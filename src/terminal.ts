import { InputParser, type InputEvent } from "./input.js";

export interface Caps {
  /** Terminal answered the kitty graphics protocol query. */
  graphics: boolean;
  /** Terminal supports the kitty keyboard protocol. */
  kittyKeyboard: boolean;
  /** Cell size in pixels (estimated if the terminal didn't say). */
  cellW: number;
  cellH: number;
}

const ESC = "\x1b";
export const SYNC_START = `${ESC}[?2026h`;
export const SYNC_END = `${ESC}[?2026l`;

export class Terminal {
  private parser = new InputParser();
  private listeners = new Set<(e: InputEvent) => void>();
  private escTimer: NodeJS.Timeout | undefined;
  private active = false;
  private kbdPushed = false;
  /** Set when kitty graphics are in use, so images are cleaned up on exit. */
  usesGraphics = false;

  get cols(): number {
    return process.stdout.columns || 80;
  }

  get rows(): number {
    return process.stdout.rows || 24;
  }

  write(s: string): void {
    if (s) process.stdout.write(s);
  }

  start(): void {
    const { stdin } = process;
    stdin.setRawMode(true);
    stdin.setEncoding("utf8");
    stdin.resume();
    stdin.on("data", this.onData);
    // alternate screen, hide cursor, SGR mouse reporting, clear
    this.write(`${ESC}[?1049h${ESC}[?25l${ESC}[?1000h${ESC}[?1006h${ESC}[2J`);
    this.active = true;
  }

  stop(): void {
    if (!this.active) return;
    this.active = false;
    clearTimeout(this.escTimer);
    let s = "";
    if (this.kbdPushed) s += `${ESC}[<u`;
    if (this.usesGraphics) s += `${ESC}_Ga=d,d=A,q=2${ESC}\\`;
    s += `${ESC}[?1006l${ESC}[?1000l${ESC}[0m${ESC}[?25h${ESC}[?1049l`;
    this.write(s);
    process.stdin.off("data", this.onData);
    if (process.stdin.isTTY) process.stdin.setRawMode(false);
    process.stdin.pause();
  }

  on(fn: (e: InputEvent) => void): void {
    this.listeners.add(fn);
  }

  off(fn: (e: InputEvent) => void): void {
    this.listeners.delete(fn);
  }

  enableKittyKeyboard(): void {
    // flag 1: disambiguate escape codes (so Escape is reported unambiguously)
    this.write(`${ESC}[>1u`);
    this.kbdPushed = true;
  }

  /** Query terminal capabilities. Resolves once the terminal answers DA1, or after a timeout. */
  detect(timeoutMs = 1000): Promise<Caps> {
    return new Promise((resolve) => {
      const caps: Caps = { graphics: false, kittyKeyboard: false, cellW: 0, cellH: 0 };
      let winW = 0;
      let winH = 0;
      const onEvent = (e: InputEvent) => {
        if (e.type !== "reply") return;
        if (e.kind === "graphics") caps.graphics = e.ok;
        else if (e.kind === "kbd") caps.kittyKeyboard = true;
        else if (e.kind === "cell") [caps.cellW, caps.cellH] = [e.w, e.h];
        else if (e.kind === "win") [winW, winH] = [e.w, e.h];
        else if (e.kind === "da") finish();
      };
      const finish = () => {
        clearTimeout(timer);
        this.off(onEvent);
        if (!caps.cellW && winW) {
          caps.cellW = winW / this.cols;
          caps.cellH = winH / this.rows;
        }
        if (!caps.cellW || !caps.cellH) {
          caps.cellW = 10;
          caps.cellH = 20;
        }
        resolve(caps);
      };
      const timer = setTimeout(finish, timeoutMs);
      this.on(onEvent);
      this.write(
        `${ESC}_Gi=31,s=1,v=1,a=q,t=d,f=24;AAAA${ESC}\\` + // kitty graphics query
          `${ESC}[16t${ESC}[14t` + // cell size, window size in pixels
          `${ESC}[?u` + // kitty keyboard query
          `${ESC}[c`, // primary device attributes (everyone answers this)
      );
    });
  }

  private onData = (data: string) => {
    clearTimeout(this.escTimer);
    this.emit(this.parser.feed(data));
    if (this.parser.hasPending()) {
      this.escTimer = setTimeout(() => this.emit(this.parser.flush()), 40);
    }
  };

  private emit(events: InputEvent[]): void {
    for (const e of events) for (const fn of [...this.listeners]) fn(e);
  }
}
