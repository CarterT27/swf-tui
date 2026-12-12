import assert from "node:assert/strict";
import { test } from "node:test";

import { computeStats, finishedGames, timeAgo } from "./history.js";
import type { GameRecord } from "./storage.js";

const rec = (o: Partial<GameRecord>): GameRecord => ({
  id: "x", mode: "classic", startedAt: 0, endedAt: 1000, deck: [], events: [], hints: [], ...o,
});

test("finishedGames keeps finished hint-free games of the mode, newest first", () => {
  const games = [
    rec({ id: "a", startedAt: 1 }),
    rec({ id: "b", startedAt: 3 }),
    rec({ id: "abandoned", endedAt: null, abandonedAt: 5 }),
    rec({ id: "hinted", hints: [2] }),
    rec({ id: "ultra", mode: "ultra" }),
  ];
  assert.deepEqual(finishedGames(games, "classic").map((g) => g.id), ["b", "a"]);
});

test("computeStats matches the web version's numbers", () => {
  const ev = (n: number) => Array.from({ length: n }, (_, i) => ({ time: i, cards: [] }));
  const st = computeStats([
    rec({ startedAt: 0, endedAt: 60_000, events: ev(25) }),
    rec({ startedAt: 0, endedAt: 90_000, events: ev(27) }),
  ]);
  assert.deepEqual(st, { finishedGames: 2, totalSets: 52, fastestTime: 60_000, totalTime: 150_000 });
  assert.equal(computeStats([]).fastestTime, Infinity);
});

test("timeAgo uses moment-style buckets", () => {
  const m = 60_000, h = 60 * m, d = 24 * h;
  assert.equal(timeAgo(0, 10_000), "a few seconds ago");
  assert.equal(timeAgo(0, 60_000), "a minute ago");
  assert.equal(timeAgo(0, 5 * m), "5 minutes ago");
  assert.equal(timeAgo(0, h), "an hour ago");
  assert.equal(timeAgo(0, 3 * h), "3 hours ago");
  assert.equal(timeAgo(0, 30 * h), "a day ago");
  assert.equal(timeAgo(0, 4 * d), "4 days ago");
  assert.equal(timeAgo(0, 100 * d), "3 months ago");
  assert.equal(timeAgo(0, 400 * d), "a year ago");
  assert.equal(timeAgo(0, 800 * d), "2 years ago");
});
