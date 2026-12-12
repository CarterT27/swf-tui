/**
 * Statistics over the game history, matching the web version's profile page:
 * only finished games played without hints count.
 */

import type { Mode } from "./game.js";
import type { GameRecord } from "./storage.js";

export interface HistoryStats {
  finishedGames: number;
  totalSets: number;
  /** Infinity when there are no finished games. */
  fastestTime: number;
  totalTime: number;
}

export const gameLength = (g: GameRecord): number => (g.endedAt ?? g.startedAt) - g.startedAt;

/** Finished, hint-free games of one mode, newest first. */
export function finishedGames(history: GameRecord[], mode: Mode): GameRecord[] {
  return history
    .filter((g) => g.mode === mode && g.endedAt !== null && g.hints.length === 0)
    .sort((a, b) => b.startedAt - a.startedAt);
}

export function computeStats(games: GameRecord[]): HistoryStats {
  const stats: HistoryStats = { finishedGames: 0, totalSets: 0, fastestTime: Infinity, totalTime: 0 };
  for (const g of games) {
    const len = gameLength(g);
    stats.finishedGames++;
    stats.totalSets += g.events.length;
    stats.totalTime += len;
    stats.fastestTime = Math.min(stats.fastestTime, len);
  }
  return stats;
}

/** "3 hours ago", with the same thresholds as moment.js's relative time. */
export function timeAgo(then: number, now: number = Date.now()): string {
  const s = Math.max(0, (now - then) / 1000);
  const m = s / 60;
  const h = m / 60;
  const d = h / 24;
  const n = (v: number, unit: string) => `${Math.round(v)} ${unit}s ago`;
  if (s < 45) return "a few seconds ago";
  if (s < 90) return "a minute ago";
  if (m < 45) return n(m, "minute");
  if (m < 90) return "an hour ago";
  if (h < 22) return n(h, "hour");
  if (h < 36) return "a day ago";
  if (d < 26) return n(d, "day");
  if (d < 45) return "a month ago";
  if (d < 320) return n(d / 30.4, "month");
  if (d < 548) return "a year ago";
  return n(d / 365, "year");
}
