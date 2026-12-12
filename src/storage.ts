/** Local persistence: best times and display settings, under ~/.config/trio-tui. */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import type { Mode } from "./game.js";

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
