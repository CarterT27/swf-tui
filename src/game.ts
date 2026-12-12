/**
 * Game rules and state.
 *
 * A card is a 4-character string of digits 0..2: color, shape, shading, count-1.
 * Three cards form a trio when, for every feature, the values are all the same
 * or all different, i.e. each column of digits sums to 0 mod 3.
 */

export type Card = string;
export type Mode = "classic" | "junior" | "chain" | "ultra";

export interface ModeInfo {
  name: string;
  description: string;
  /** Number of cards in one valid group. */
  size: 3 | 4;
  /** What a valid group is called. */
  noun: string;
}

export const MODES: Record<Mode, ModeInfo> = {
  classic: {
    name: "Classic",
    description: "Find 3 cards where each feature is all same or all different.",
    size: 3,
    noun: "trio",
  },
  junior: {
    name: "Junior",
    description: "Classic with only solid cards: a short 27-card deck.",
    size: 3,
    noun: "trio",
  },
  chain: {
    name: "Chain",
    description: "Every trio must reuse one card from the previous trio.",
    size: 3,
    noun: "trio",
  },
  ultra: {
    name: "Ultra",
    description: "Find 4 cards: two pairs that each need the same third card.",
    size: 4,
    noun: "quad",
  },
};

export const MODE_ORDER: Mode[] = ["classic", "junior", "chain", "ultra"];

export function allCards(): Card[] {
  const deck: Card[] = [];
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      for (let k = 0; k < 3; k++)
        for (let l = 0; l < 3; l++) deck.push(`${i}${j}${k}${l}`);
  return deck;
}

export function shuffle<T>(arr: T[], rng: () => number = Math.random): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function checkTrio(a: Card, b: Card, c: Card): boolean {
  for (let i = 0; i < 4; i++) {
    if ((a.charCodeAt(i) + b.charCodeAt(i) + c.charCodeAt(i)) % 3 !== 0) return false;
  }
  return true;
}

/** The unique card c such that {a, b, c} is a trio. */
export function complete(a: Card, b: Card): Card {
  let c = "";
  for (let i = 0; i < 4; i++) {
    const sum = a.charCodeAt(i) - 48 + (b.charCodeAt(i) - 48);
    c += String((3 - (sum % 3)) % 3);
  }
  return c;
}

/** If the four cards form an ultra quad, returns them ordered as two pairs. */
export function checkUltra(a: Card, b: Card, c: Card, d: Card): Card[] | null {
  if (complete(a, b) === complete(c, d)) return [a, b, c, d];
  if (complete(a, c) === complete(b, d)) return [a, c, b, d];
  if (complete(a, d) === complete(b, c)) return [a, d, b, c];
  return null;
}

/**
 * Find a valid group among `cards`. In chain mode with a previous trio `old`,
 * the result is [cardFromOld, a, b].
 */
export function findGroup(cards: Card[], mode: Mode, old: Card[] = []): Card[] | null {
  const present = new Set(cards);
  const pairCompletions: Record<string, [Card, Card]> = {};
  for (let i = 0; i < cards.length; i++) {
    for (let j = i + 1; j < cards.length; j++) {
      const c = complete(cards[i], cards[j]);
      if (mode === "classic" || mode === "junior" || (mode === "chain" && old.length === 0)) {
        if (present.has(c)) return [cards[i], cards[j], c];
      } else if (mode === "chain") {
        if (old.includes(c)) return [c, cards[i], cards[j]];
      } else {
        if (c in pairCompletions) return [...pairCompletions[c], cards[i], cards[j]];
        pairCompletions[c] = [cards[i], cards[j]];
      }
    }
  }
  return null;
}

/** Smallest board size >= minSize (in steps to a multiple of 3) that contains a group. */
function boardSizeFor(current: Card[], mode: Mode, minSize: number, old: Card[]): number {
  let len = Math.min(current.length, minSize);
  while (len < current.length && !findGroup(current.slice(0, len), mode, old)) {
    len += 3 - (len % 3);
  }
  return len;
}

/** Remove cards from play, keeping the positions of remaining board cards when possible. */
function removeCards(current: Card[], cards: Card[]): void {
  const canPreserve =
    cards.every((c) => current.indexOf(c) < 12) && current.length >= 12 + cards.length;
  if (canPreserve) {
    const replacements = current.splice(12, cards.length);
    cards.forEach((c, i) => {
      current[current.indexOf(c)] = replacements[i];
    });
  } else {
    for (const c of cards) current.splice(current.indexOf(c), 1);
  }
}

export type PickResult =
  | { kind: "none" }
  | { kind: "found"; cards: Card[] }
  | { kind: "wrong"; message: string };

/** One group found during a game. */
export interface GameEvent {
  /** Epoch ms when the group was submitted. */
  time: number;
  /** The group as submitted (ultra: two pairs; chain: reused card first). */
  cards: Card[];
}

export class Game {
  readonly mode: Mode;
  /** All cards still in play: the board (first `boardSize`) then the draw pile. */
  current: Card[];
  boardSize: number;
  /** The previous trio in chain mode. */
  lastSet: Card[] = [];
  selected: Card[] = [];
  found = 0;
  hintLevel = 0;
  hintsUsed = 0;
  /** Epoch ms of each hint reveal. */
  readonly hintTimes: number[] = [];
  /** Every group found, in order. With `deck`, enough to replay the whole game. */
  readonly events: GameEvent[] = [];
  /** The shuffled deck the game started from. */
  readonly deck: readonly Card[];
  readonly startedAt: number;
  endedAt: number | null = null;

  /** Pass `deck` (a recorded `Game.deck`) to replay a game; otherwise one is shuffled with `rng`. */
  constructor(mode: Mode, rng: () => number = Math.random, now: number = Date.now(), deck?: readonly Card[]) {
    this.mode = mode;
    if (!deck) {
      deck = shuffle(allCards(), rng);
      if (mode === "junior") deck = deck.filter((c) => c[2] === "0");
    }
    this.current = [...deck];
    this.deck = [...deck];
    this.boardSize = boardSizeFor(this.current, mode, 12, []);
    this.startedAt = now;
  }

  get info(): ModeInfo {
    return MODES[this.mode];
  }

  get board(): Card[] {
    return this.current.slice(0, this.boardSize);
  }

  get deckCount(): number {
    return this.current.length - this.boardSize;
  }

  /** Cards as laid out on screen: in chain mode the previous trio comes first. */
  get displayed(): Card[] {
    return this.mode === "chain" ? [...this.lastSet, ...this.board] : this.board;
  }

  get over(): boolean {
    return this.endedAt !== null;
  }

  elapsed(now: number = Date.now()): number {
    return (this.endedAt ?? now) - this.startedAt;
  }

  /** Cards currently revealed by hints. */
  get hinted(): Card[] {
    if (this.hintLevel === 0) return [];
    const answer = findGroup(this.board, this.mode, this.lastSet);
    return answer ? answer.slice(0, this.hintLevel) : [];
  }

  /** Reveal one more card of a valid group. Returns false if nothing more to reveal. */
  hint(now: number = Date.now()): boolean {
    if (this.over || this.hintLevel >= this.info.size) return false;
    if (!findGroup(this.board, this.mode, this.lastSet)) return false;
    this.hintLevel++;
    this.hintsUsed++;
    this.hintTimes.push(now);
    return true;
  }

  clearSelection(): void {
    this.selected = [];
  }

  /** Toggle a card in the selection; submits automatically when the selection is full. */
  pick(card: Card, now: number = Date.now()): PickResult {
    if (this.over) return { kind: "none" };
    const sel = this.selected;
    if (sel.includes(card)) {
      this.selected = sel.filter((c) => c !== card);
      return { kind: "none" };
    }

    if (this.mode === "classic" || this.mode === "junior") {
      const vals = [...sel, card];
      if (vals.length < 3) {
        this.selected = vals;
        return { kind: "none" };
      }
      this.selected = [];
      if (!checkTrio(vals[0], vals[1], vals[2])) return { kind: "wrong", message: "Not a trio" };
      this.apply(vals, vals, now);
      return { kind: "found", cards: vals };
    }

    if (this.mode === "ultra") {
      const vals = [...sel, card];
      if (vals.length < 4) {
        this.selected = vals;
        return { kind: "none" };
      }
      this.selected = [];
      const res = checkUltra(vals[0], vals[1], vals[2], vals[3]);
      if (!res) return { kind: "wrong", message: "Not a quad" };
      this.apply(res, res, now);
      return { kind: "found", cards: res };
    }

    // Chain: a card from the previous trio always sits at the front of the selection.
    const last = this.lastSet;
    let vals: Card[];
    if (last.includes(card)) {
      if (sel.length > 0 && last.includes(sel[0])) {
        this.selected = [card, ...sel.slice(1)];
        return { kind: "none" };
      }
      vals = [card, ...sel];
    } else {
      vals = [...sel, card];
    }
    if (vals.length < 3) {
      this.selected = vals;
      return { kind: "none" };
    }
    this.selected = [];
    if (last.length > 0 && !last.includes(vals[0])) {
      return { kind: "wrong", message: "Use one card from the previous trio" };
    }
    if (!checkTrio(vals[0], vals[1], vals[2])) return { kind: "wrong", message: "Not a trio" };
    const removed = last.length === 0 ? vals : vals.slice(1);
    this.apply(vals, removed, now);
    return { kind: "found", cards: vals };
  }

  private apply(group: Card[], removed: Card[], now: number): void {
    removeCards(this.current, removed);
    this.events.push({ time: now, cards: [...group] });
    this.found++;
    this.hintLevel = 0;
    const minSize = Math.max(this.boardSize - removed.length, 12);
    if (this.mode === "chain") this.lastSet = group.slice(0, 3);
    this.boardSize = boardSizeFor(this.current, this.mode, minSize, this.lastSet);
    if (!findGroup(this.current, this.mode, this.lastSet)) this.endedAt = now;
  }
}

export function formatTime(ms: number, tenths = false): string {
  ms = Math.max(0, ms);
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  const base = (h ? `${h}:` : "") + `${mm}:${ss}`;
  return tenths ? `${base}.${Math.floor((ms % 1000) / 100)}` : base;
}
