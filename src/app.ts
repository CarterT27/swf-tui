import { TEXT_COLORS, count, glyph } from "./cards.js";
import { Game, MODES, MODE_ORDER, formatTime, type Card, type Mode } from "./game.js";
import { Graphics, type Placement } from "./graphics.js";
import type { InputEvent, KeyEvent } from "./input.js";
import { Screen, type Rect, type Style } from "./screen.js";
import { loadSettings, loadStats, modeStats, saveSettings, saveStats, type Settings } from "./storage.js";
import { SYNC_END, SYNC_START, type Caps, type Terminal } from "./terminal.js";

/**
 * Card shortcuts per layout (same as the web version's QWERTY layouts).
 * portrait: row by row, 3 per row (1 2 3 / q w e / a s d / ...).
 * landscape: column by column, 3 per column (q a z / w s x / ...).
 */
export const CARD_KEYS: Record<Settings["layout"], string> = {
  portrait: "123qweasdzxcrtyfghvbnuiojkl",
  landscape: "qazwsxedcrfvtgbyhnujmik,ol.",
};
/** Rotate cards 90° / flip the board between portrait and landscape. */
const ROTATE_KEY = ";";
const FLIP_KEY = "'";

const S = {
  bold: { bold: true },
  dim: { dim: true },
  badge: { bold: true, fg: "#1b1b1f", bg: "#ffcf5c" },
  accent: { bold: true, fg: "#ffcf5c" },
  good: { bold: true, fg: "#5fdc8a" },
  bad: { bold: true, fg: "#ff6b6b" },
  info: { fg: "#7fb8ff" },
  border: { fg: "#5c5c66" },
  keyLabel: { fg: "#9a9aa5" },
  selected: { bold: true, fg: "#ffcf5c" },
  hint: { bold: true, fg: "#5fa8ff" },
} satisfies Record<string, Style>;

type CardState = "normal" | "selected" | "hint";

interface Message {
  text: string;
  style: Style;
  until: number;
}

interface Hit {
  rect: Rect;
  action: () => void;
}

export interface AppOptions {
  graphics: boolean;
  caps: Caps;
  startMode?: Mode;
}

interface BoardLayout {
  slots: Rect[];
}

interface LayoutOptions {
  graphics: boolean;
  caps: Caps;
  /** Leave extra space after the first group of 3 (chain mode's previous trio). */
  chainGap: boolean;
  portrait: boolean;
  rotated: boolean;
}

/**
 * Lay out n cards in groups of 3: rows of 3 in portrait, columns of 3 in landscape.
 * Card i goes where the web version puts it, so the key maps line up.
 */
function layoutBoard(n: number, area: Rect, o: LayoutOptions): BoardLayout | null {
  const lines = Math.max(4, Math.ceil(n / 3));
  const cols = o.portrait ? 3 : lines;
  const rows = o.portrait ? lines : 3;
  const gapX = 1;
  const extraX = o.chainGap && !o.portrait ? 2 : 0;
  const extraY = o.chainGap && o.portrait ? 1 : 0;
  let slotW = Math.floor((area.w - gapX * (cols - 1) - extraX) / cols);
  let slotH = Math.floor((area.h - extraY) / rows);

  if (o.graphics) {
    slotW = Math.min(slotW, o.rotated ? 22 : 32);
    slotH = Math.min(slotH, o.rotated ? 16 : 12);
    // keep the card image (inside the border) at a 1.6:1 pixel aspect ratio
    const target = o.rotated ? 1 / 1.6 : 1.6;
    const innerW = (slotW - 2) * o.caps.cellW;
    const innerH = (slotH - 2) * o.caps.cellH;
    if (innerW / innerH > target) slotW = Math.floor((innerH * target) / o.caps.cellW) + 2;
    else slotH = Math.floor(innerW / target / o.caps.cellH) + 2;
    if (slotW < 4 || slotH < 4) return null;
  } else if (o.rotated) {
    slotW = Math.min(slotW, 7);
    slotH = Math.min(slotH, 7);
    if (slotW < 5 || slotH < 5) return null;
  } else {
    slotW = Math.min(slotW, 13);
    slotH = Math.min(slotH, 5);
    if (slotW < 7 || slotH < 3) return null;
  }

  const totalW = cols * slotW + gapX * (cols - 1) + extraX;
  const totalH = rows * slotH + extraY;
  const ox = area.x + Math.floor((area.w - totalW) / 2);
  const oy = area.y + Math.floor((area.h - totalH) / 2);
  const slots: Rect[] = [];
  for (let i = 0; i < n; i++) {
    const [r, c] = o.portrait ? [Math.floor(i / 3), i % 3] : [i % 3, Math.floor(i / 3)];
    slots.push({
      x: ox + c * (slotW + gapX) + (c >= 1 ? extraX : 0),
      y: oy + r * slotH + (r >= 1 ? extraY : 0),
      w: slotW,
      h: slotH,
    });
  }
  return { slots };
}

export class App {
  private view: "menu" | "game" = "menu";
  private menuIndex = 0;
  private game: Game | null = null;
  private message: Message | null = null;
  private confirmLeave = false;
  private result: { newBest: boolean; best?: number } | null = null;
  private stats = loadStats();
  private settings = loadSettings();
  private hits: Hit[] = [];
  private prevLines: string[] = [];
  private gfx: Graphics | null;
  private timer: NodeJS.Timeout | undefined;
  private resolveExit: (() => void) | undefined;

  constructor(
    private term: Terminal,
    private opts: AppOptions,
  ) {
    this.gfx = opts.graphics ? new Graphics() : null;
  }

  run(): Promise<void> {
    this.term.on(this.onInput);
    process.stdout.on("resize", this.onResize);
    this.timer = setInterval(() => this.render(), 200);
    if (this.opts.startMode) this.startGame(this.opts.startMode);
    this.render();
    return new Promise((resolve) => (this.resolveExit = resolve));
  }

  private quit(): void {
    clearInterval(this.timer);
    this.term.off(this.onInput);
    process.stdout.off("resize", this.onResize);
    this.resolveExit?.();
  }

  // ---------------------------------------------------------------- input

  private onResize = () => {
    this.prevLines = [];
    this.term.write("\x1b[2J" + (this.gfx ? this.gfx.reset() : ""));
    this.render();
  };

  private onInput = (e: InputEvent) => {
    if (e.type === "reply") return;
    if (e.type === "mouse") {
      if (e.action === "press" && e.button === 0) {
        for (let i = this.hits.length - 1; i >= 0; i--) {
          const { rect: r, action } = this.hits[i];
          if (e.x >= r.x && e.x < r.x + r.w && e.y >= r.y && e.y < r.y + r.h) {
            action();
            break;
          }
        }
      }
    } else if (e.ctrl && e.name === "c") {
      return this.quit();
    } else if (this.view === "menu") {
      this.menuKey(e);
    } else {
      this.gameKey(e);
    }
    if (this.resolveExit) this.render();
  };

  private menuKey(e: KeyEvent): void {
    const n = MODE_ORDER.length;
    if (e.name === "up" || e.name === "k") this.menuIndex = (this.menuIndex + n - 1) % n;
    else if (e.name === "down" || e.name === "j" || e.name === "tab")
      this.menuIndex = (this.menuIndex + 1) % n;
    else if (e.name === "enter" || e.name === " ") this.startGame(MODE_ORDER[this.menuIndex]);
    else if (/^[1-9]$/.test(e.name) && +e.name <= n) {
      this.menuIndex = +e.name - 1;
      this.startGame(MODE_ORDER[this.menuIndex]);
    } else if (e.name === "q" || e.name === "escape") this.quit();
  }

  private gameKey(e: KeyEvent): void {
    const g = this.game!;
    if (g.over) {
      if (e.name === "enter" || e.name === "r") this.startGame(g.mode);
      else if (e.name === "escape" || e.name === "m") this.toMenu();
      return;
    }
    if (this.confirmLeave) {
      this.confirmLeave = false;
      if (e.name === "y" || e.name === "enter") this.toMenu();
      return;
    }
    if (e.name === FLIP_KEY || e.name === ROTATE_KEY) {
      const st = this.settings;
      if (e.name === FLIP_KEY) st.layout = st.layout === "portrait" ? "landscape" : "portrait";
      else st.cards = st.cards === "vertical" ? "horizontal" : "vertical";
      saveSettings(st);
      this.prevLines = [];
      this.term.write("\x1b[2J" + (this.gfx ? this.gfx.reset() : ""));
      return;
    }
    if (e.name === "escape") {
      if (g.selected.length) g.clearSelection();
      else this.confirmLeave = true;
      return;
    }
    if (e.name === "/" || e.name === "?") {
      if (!g.hint()) this.flash("No more hints for this board", S.info);
      return;
    }
    if (e.ctrl || e.alt || e.name.length !== 1) return;
    const idx = CARD_KEYS[this.settings.layout].indexOf(e.name.toLowerCase());
    const card = g.displayed[idx];
    if (idx >= 0 && card) this.pickCard(card);
  }

  private pickCard(card: Card): void {
    const g = this.game!;
    const res = g.pick(card);
    if (res.kind === "found") {
      this.flash(`Found a ${g.info.noun}!`, S.good);
      if (g.over) this.finishGame();
    } else if (res.kind === "wrong") {
      this.flash(res.message, S.bad);
    }
  }

  // ---------------------------------------------------------------- state

  private flash(text: string, style: Style, ms = 1600): void {
    this.message = { text, style, until: Date.now() + ms };
  }

  private startGame(mode: Mode): void {
    this.game = new Game(mode);
    this.view = "game";
    this.message = null;
    this.confirmLeave = false;
    this.result = null;
    modeStats(this.stats, mode).played++;
    saveStats(this.stats);
  }

  private finishGame(): void {
    const g = this.game!;
    const ms = modeStats(this.stats, g.mode);
    ms.completed++;
    const time = g.elapsed();
    let newBest = false;
    if (g.hintsUsed === 0 && (ms.best === undefined || time < ms.best)) {
      ms.best = time;
      newBest = true;
    }
    this.result = { newBest, best: ms.best };
    this.message = null;
    saveStats(this.stats);
  }

  private toMenu(): void {
    this.view = "menu";
    this.game = null;
    this.message = null;
    this.confirmLeave = false;
  }

  // ---------------------------------------------------------------- rendering

  private render(): void {
    const W = this.term.cols;
    const H = this.term.rows;
    const scr = new Screen(W, H);
    const placements: Placement[] = [];
    this.hits = [];
    if (W < 40 || H < 14) {
      scr.center(0, W, Math.floor(H / 2), "Please make the terminal larger", S.bad);
    } else if (this.view === "menu") {
      this.drawMenu(scr, placements);
    } else {
      this.drawGame(scr, placements);
    }
    this.flush(scr, placements);
  }

  private flush(scr: Screen, placements: Placement[]): void {
    const lines = scr.lines();
    let out = "";
    lines.forEach((line, i) => {
      if (this.prevLines[i] !== line) out += `\x1b[${i + 1};1H${line}`;
    });
    this.prevLines = lines;
    if (this.gfx) out += this.gfx.frame(placements);
    if (out) this.term.write(SYNC_START + out + SYNC_END);
  }

  private drawCard(
    scr: Screen,
    slot: Rect,
    card: Card,
    label: string,
    state: CardState,
    placements: Placement[],
    rotated = false,
  ): void {
    const border = state === "selected" ? S.selected : state === "hint" ? S.hint : S.border;
    scr.box(slot, border, state === "selected");
    if (label) scr.text(slot.x + 1, slot.y, label, state === "normal" ? S.keyLabel : border);
    const inner = { x: slot.x + 1, y: slot.y + 1, w: slot.w - 2, h: slot.h - 2 };
    if (this.gfx) {
      placements.push({
        card,
        x: inner.x,
        y: inner.y,
        cols: inner.w,
        rows: inner.h,
        pxW: Math.round(inner.w * this.opts.caps.cellW),
        pxH: Math.round(inner.h * this.opts.caps.cellH),
        rotated,
      });
      return;
    }
    const n = count(card);
    const style = { fg: TEXT_COLORS[+card[0]], bold: true };
    if (rotated) {
      // shapes stacked vertically
      const gap = inner.h >= 2 * n - 1 ? 2 : 1;
      const y0 = inner.y + Math.floor((inner.h - ((n - 1) * gap + 1)) / 2);
      for (let k = 0; k < n; k++) scr.center(inner.x, inner.w, y0 + k * gap, glyph(card), style);
    } else {
      const glyphs = Array<string>(n).fill(glyph(card));
      const str = inner.w >= 2 * n - 1 ? glyphs.join(" ") : glyphs.join("");
      scr.center(inner.x, inner.w, inner.y + Math.floor((inner.h - 1) / 2), str, style);
    }
  }

  private drawMenu(scr: Screen, placements: Placement[]): void {
    const { w: W, h: H } = scr;
    let y = 1;
    scr.center(0, W, y, " T R I O ", S.badge);
    y += 2;
    scr.center(0, W, y, "Find cards where every feature is all the same or all different.");
    y += 2;

    // An example trio: every feature differs.
    const example = ["0000", "1111", "2222"];
    const slotW = this.gfx ? 16 : 11;
    const slotH = this.gfx ? 6 : 5;
    if (H >= y + slotH + 2 + MODE_ORDER.length * 2 + 4) {
      const totalW = example.length * slotW + (example.length - 1) * 2;
      const ox = Math.floor((W - totalW) / 2);
      example.forEach((card, i) => {
        const slot = { x: ox + i * (slotW + 2), y, w: slotW, h: slotH };
        this.drawCard(scr, slot, card, "", "normal", placements);
      });
      y += slotH;
      scr.center(0, W, y, "color · shape · shading · count", S.dim);
      y += 2;
    }

    const listW = Math.min(W - 4, 92);
    const x0 = Math.floor((W - listW) / 2);
    MODE_ORDER.forEach((mode, i) => {
      const info = MODES[mode];
      const active = i === this.menuIndex;
      const st = this.stats[mode];
      const best = st?.best !== undefined ? `best ${formatTime(st.best, true)}` : "";
      scr.text(x0, y, active ? "›" : " ", S.accent);
      scr.text(x0 + 2, y, `${i + 1}`, S.dim);
      scr.text(x0 + 4, y, info.name, active ? S.accent : S.bold);
      const descW = listW - 14 - best.length - 2;
      const desc = info.description.length > descW ? info.description.slice(0, descW - 1) + "…" : info.description;
      scr.text(x0 + 13, y, desc, active ? undefined : S.dim);
      scr.text(x0 + listW - best.length, y, best, S.dim);
      this.hits.push({
        rect: { x: x0, y, w: listW, h: 1 },
        action: () => {
          this.menuIndex = i;
          this.startGame(mode);
        },
      });
      y += 2;
    });

    scr.center(0, W, H - 2, "↑↓ choose   enter play   1-4 quick start   q quit", S.dim);
    const mode = this.gfx ? "kitty graphics" : "text cards";
    scr.text(W - mode.length - 1, H - 1, mode, S.dim);
  }

  private drawGame(scr: Screen, placements: Placement[]): void {
    const g = this.game!;
    const { w: W, h: H } = scr;
    const info = g.info;

    // header
    let x = scr.text(1, 0, " TRIO ", S.badge);
    scr.text(x + 1, 0, info.name, S.bold);
    const parts = [formatTime(g.elapsed()), `${info.noun}s ${g.found}`, `deck ${g.deckCount}`];
    if (g.hintsUsed) parts.push(`hints ${g.hintsUsed}`);
    const right = parts.join("   ");
    scr.text(W - right.length - 1, 0, right);

    const area = { x: 1, y: 2, w: W - 2, h: H - 5 };
    if (g.over) this.drawSummary(scr, area);
    else this.drawBoard(scr, area, placements);

    // footer
    const now = Date.now();
    if (this.confirmLeave) {
      scr.center(0, W, H - 2, "Leave this game?  y / enter = leave   any other key = stay", S.accent);
    } else if (this.message && this.message.until > now) {
      scr.center(0, W, H - 2, this.message.text, this.message.style);
    }
    const help = g.over
      ? "enter play again   esc menu   ctrl+c quit"
      : `keys/click pick · esc clear · / hint · ${FLIP_KEY} flip · ${ROTATE_KEY} rotate · ^C quit`;
    scr.center(0, W, H - 1, help, S.dim);
  }

  private drawBoard(scr: Screen, area: Rect, placements: Placement[]): void {
    const g = this.game!;
    const cards = g.displayed;
    const portrait = this.settings.layout === "portrait";
    const chainGap = g.mode === "chain" && g.lastSet.length > 0;
    const opts = { graphics: !!this.gfx, caps: this.opts.caps, chainGap, portrait };
    // Rotated cards are tall; if they don't fit, fall back to unrotated ones.
    let rotated = this.settings.cards === "horizontal";
    let layout = layoutBoard(cards.length, area, { ...opts, rotated });
    if (!layout && rotated) {
      rotated = false;
      layout = layoutBoard(cards.length, area, { ...opts, rotated });
    }
    if (!layout) {
      scr.center(area.x, area.w, area.y + Math.floor(area.h / 2), "Please make the terminal larger", S.bad);
      return;
    }
    const keys = CARD_KEYS[this.settings.layout];
    const selected = new Set(g.selected);
    const hinted = new Set(g.hinted);
    layout.slots.forEach((slot, i) => {
      const card = cards[i];
      const state: CardState = selected.has(card) ? "selected" : hinted.has(card) ? "hint" : "normal";
      this.drawCard(scr, slot, card, keys[i] ?? "", state, placements, rotated);
      this.hits.push({ rect: slot, action: () => this.pickCard(card) });
    });
    if (chainGap) {
      // separate the previous trio (the first group of 3) from the board
      const [a, , c] = layout.slots;
      if (portrait) {
        const sepY = a.y + a.h;
        scr.text(a.x, sepY, "┄".repeat(c.x + c.w - a.x), S.border);
        if (a.y - 1 >= 1) scr.center(a.x, c.x + c.w - a.x, a.y - 1, "previous", S.dim);
      } else {
        const sepX = a.x + a.w + 1;
        for (let yy = a.y; yy < c.y + c.h; yy++) scr.text(sepX, yy, "┊", S.border);
        if (a.y - 1 >= 1) scr.center(a.x, a.w, a.y - 1, "previous", S.dim);
      }
    }
  }

  private drawSummary(scr: Screen, area: Rect): void {
    const g = this.game!;
    const r = this.result;
    const lines: [string, Style | undefined][] = [
      [`${g.info.name} complete!`, S.good],
      ["", undefined],
      [`time ${formatTime(g.elapsed(), true)}     ${g.info.noun}s ${g.found}     hints ${g.hintsUsed}`, S.bold],
    ];
    if (r?.newBest) lines.push(["New best time!", S.accent]);
    else if (r?.best !== undefined) lines.push([`best ${formatTime(r.best, true)}`, S.dim]);
    if (g.hintsUsed) lines.push(["hints were used, so this run doesn't count toward best time", S.dim]);
    lines.push(["", undefined], ["enter  play again        esc  menu", undefined]);

    const boxW = Math.min(area.w, 66);
    const boxH = lines.length + 4;
    const bx = area.x + Math.floor((area.w - boxW) / 2);
    const by = area.y + Math.floor((area.h - boxH) / 2);
    scr.box({ x: bx, y: by, w: boxW, h: boxH }, S.border);
    lines.forEach(([text, style], i) => scr.center(bx, boxW, by + 2 + i, text, style));
  }
}
