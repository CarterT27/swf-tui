/** Local persistence: game history, best times and display settings, under ~/.config/trio-tui. */

import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import type { Card, Game, GameEvent, Mode } from "./game.js";

const dir = join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "trio-tui");

function readJson<T>(name: string, fallback: T): T {
  try {
    return { ...fallback, ...JSON.parse(readFileSync(join(dir, name), "utf8")) };
  } catch {
    return fallback;
  }
}

function writeJson(name: string, value: unknown): void {
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, name), JSON.stringify(value, null, 2) + "\n");
  } catch {
    // persistence is best-effort
  }
}

// ------------------------------------------------------------------ stats

export interface ModeStats {
  played: number;
  completed: number;
  /** Best completion time in ms, without hints. */
  best?: number;
}

export type Stats = Partial<Record<Mode, ModeStats>>;

export const loadStats = (): Stats => readJson<Stats>("stats.json", {});
export const saveStats = (stats: Stats): void => writeJson("stats.json", stats);

export function modeStats(stats: Stats, mode: Mode): ModeStats {
  return (stats[mode] ??= { played: 0, completed: 0 });
}

// ---------------------------------------------------------------- history

/**
 * Every game ever played, one JSON object per line in games.jsonl (append-only, no limit).
 * Times are epoch ms. `deck` plus `events` replays the game exactly.
 */
export interface GameRecord {
  id: string;
  mode: Mode;
  startedAt: number;
  /** When the last group was found; null if the game was abandoned. */
  endedAt: number | null;
  /** When an unfinished game was left (menu, quit, or terminal closed). */
  abandonedAt?: number;
  /** The shuffled deck the game started from. */
  deck: Card[];
  /** Each group found, with its timestamp. */
  events: GameEvent[];
  /** Timestamp of each hint reveal. */
  hints: number[];
}

const HISTORY = "games.jsonl";

export function gameRecord(game: Game, now: number = Date.now()): GameRecord {
  return {
    id: randomUUID(),
    mode: game.mode,
    startedAt: game.startedAt,
    endedAt: game.endedAt,
    ...(game.over ? {} : { abandonedAt: now }),
    deck: [...game.deck],
    events: game.events,
    hints: game.hintTimes,
  };
}

export function appendGame(record: GameRecord): void {
  try {
    mkdirSync(dir, { recursive: true });
    appendFileSync(join(dir, HISTORY), JSON.stringify(record) + "\n");
  } catch {
    // persistence is best-effort
  }
}

export function loadHistory(): GameRecord[] {
  let text: string;
  try {
    text = readFileSync(join(dir, HISTORY), "utf8");
  } catch {
    return [];
  }
  const games: GameRecord[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      games.push(JSON.parse(line));
    } catch {
      // skip a line torn by a crash
    }
  }
  return games;
}

// --------------------------------------------------------------- settings

export interface Settings {
  /** portrait: 3 columns, rows grow downward. landscape: 3 rows, columns grow rightward. */
  layout: "portrait" | "landscape";
  /** vertical: cards are wide (shapes side by side). horizontal: cards rotated 90°. */
  cards: "vertical" | "horizontal";
}

const DEFAULT_SETTINGS: Settings = { layout: "landscape", cards: "vertical" };

export const loadSettings = (): Settings => readJson("settings.json", DEFAULT_SETTINGS);
export const saveSettings = (s: Settings): void => writeJson("settings.json", s);
