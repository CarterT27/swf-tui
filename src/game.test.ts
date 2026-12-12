import assert from "node:assert/strict";
import { test } from "node:test";

import { Game, MODE_ORDER, checkTrio, checkUltra, complete, findGroup, type Mode } from "./game.js";

function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

test("checkTrio and complete agree", () => {
  assert.equal(checkTrio("0000", "1111", "2222"), true);
  assert.equal(checkTrio("0000", "0000", "0000"), true);
  assert.equal(checkTrio("0000", "0001", "0000"), false);
  assert.equal(complete("0120", "1200"), "2010");
  assert.equal(checkTrio("0120", "1200", complete("0120", "1200")), true);
});

test("checkUltra finds pairing", () => {
  const a = "0000", b = "1111";
  const c = "0120";
  const d = complete(complete(a, b), c); // c,d complete to same card as a,b
  assert.deepEqual(checkUltra(a, c, b, d), [a, b, c, d]);
});

/** Play a whole game by always taking the first group found on the board. */
function autoplay(mode: Mode, seed: number) {
  const g = new Game(mode, seeded(seed), 0);
  let t = 0;
  while (!g.over) {
    const group = findGroup(g.board, mode, g.lastSet);
    assert.ok(group, `board should always contain a group while not over (${mode})`);
    let last: ReturnType<Game["pick"]> = { kind: "none" };
    for (const c of group) last = g.pick(c, ++t);
    assert.equal(last.kind, "found");
    assert.ok(g.found < 100);
  }
  return g;
}

for (const mode of MODE_ORDER) {
  test(`autoplay completes a ${mode} game`, () => {
    for (let seed = 1; seed <= 20; seed++) {
      const g = autoplay(mode, seed);
      assert.equal(findGroup(g.current, mode, g.lastSet), null);
      if (mode === "junior") assert.ok(g.found <= 9);
    }
  });
}

test("wrong pick reports and clears selection", () => {
  const g = new Game("classic", seeded(3), 0);
  const board = g.board;
  // find three cards that are NOT a trio
  let triple: string[] | null = null;
  outer: for (let i = 0; i < board.length; i++)
    for (let j = i + 1; j < board.length; j++)
      for (let k = j + 1; k < board.length; k++)
        if (!checkTrio(board[i], board[j], board[k])) {
          triple = [board[i], board[j], board[k]];
          break outer;
        }
  assert.ok(triple);
  g.pick(triple[0]);
  g.pick(triple[1]);
  assert.equal(g.selected.length, 2);
  assert.equal(g.pick(triple[2]).kind, "wrong");
  assert.equal(g.selected.length, 0);
});

test("chain requires a card from the previous trio", () => {
  const g = new Game("chain", seeded(5), 0);
  const first = findGroup(g.board, "chain", [])!;
  for (const c of first) g.pick(c);
  assert.equal(g.lastSet.length, 3);
  assert.equal(g.displayed.length, g.board.length + 3);
  // any trio purely from the board is rejected
  const boardOnly = findGroup(g.board, "classic");
  if (boardOnly) {
    g.pick(boardOnly[0]);
    g.pick(boardOnly[1]);
    const r = g.pick(boardOnly[2]);
    assert.equal(r.kind, "wrong");
  }
});

test("hints reveal up to group size", () => {
  const g = new Game("ultra", seeded(9), 0);
  for (let i = 0; i < 4; i++) assert.equal(g.hint(), true);
  assert.equal(g.hint(), false);
  assert.equal(g.hinted.length, 4);
  assert.ok(checkUltra(...(g.hinted as [string, string, string, string])));
});

test("deck and events replay a game exactly", () => {
  for (const mode of MODE_ORDER) {
    const g = autoplay(mode, 11);
    assert.equal(g.events.length, g.found);
    assert.equal(g.events.at(-1)!.time, g.endedAt);
    // replay: a game dealt from the recorded deck accepts the recorded groups in order
    const r = new Game(mode, undefined, g.startedAt, g.deck);
    for (const e of g.events) {
      let last: ReturnType<Game["pick"]> = { kind: "none" };
      for (const c of e.cards) last = r.pick(c, e.time);
      assert.equal(last.kind, "found", `${mode} replay`);
    }
    assert.equal(r.endedAt, g.endedAt);
  }
});

test("hint timestamps are recorded", () => {
  const g = new Game("classic", seeded(9), 0);
  g.hint(5);
  g.hint(7);
  assert.deepEqual(g.hintTimes, [5, 7]);
});
