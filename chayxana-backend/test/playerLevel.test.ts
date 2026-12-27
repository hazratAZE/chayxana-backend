import assert from "node:assert/strict";
import { describe, it } from "mocha";
import {
  levelForXp,
  levelRewardCoins,
  pickBotLevel,
  xpForGame,
  xpFromPastGames,
  xpToReachLevel,
} from "../src/services/playerLevel.js";

describe("player level", () => {
  it("gives XP for finishing a game and half of it without another real player", () => {
    assert.equal(xpForGame("win", 4), 100);
    assert.equal(xpForGame("win", 2), 100);
    assert.equal(xpForGame("loss", 2), 40);
    assert.equal(xpForGame("draw", 2), 40);
    assert.equal(xpForGame("win", 1), 50);
    assert.equal(xpForGame("loss", 1), 20);
  });

  it("asks for 100 XP first and 50 more for every further level", () => {
    assert.deepEqual(
      [1, 2, 3, 4, 5, 10, 20, 50].map(xpToReachLevel),
      [0, 100, 250, 450, 700, 2_700, 10_450, 63_700],
    );
  });

  it("changes the level exactly at its boundary", () => {
    assert.deepEqual(levelForXp(0), { level: 1, xpInLevel: 0, xpForNextLevel: 100 });
    assert.deepEqual(levelForXp(99), { level: 1, xpInLevel: 99, xpForNextLevel: 100 });
    assert.deepEqual(levelForXp(100), { level: 2, xpInLevel: 0, xpForNextLevel: 150 });
    for (let level = 2; level <= 2_000; level++) {
      const start = xpToReachLevel(level);
      assert.equal(levelForXp(start).level, level);
      assert.equal(levelForXp(start - 1).level, level - 1);
    }
  });

  it("rewards every level once, and every tenth with more", () => {
    assert.equal(levelRewardCoins(4, 4), 0);
    assert.equal(levelRewardCoins(1, 2), 50);
    assert.equal(levelRewardCoins(9, 10), 250);
    assert.equal(levelRewardCoins(10, 11), 50);
    assert.equal(levelRewardCoins(8, 11), 350);
  });

  it("keeps bots close to the level of the real players", () => {
    assert.equal(pickBotLevel([10, 14], () => 0), 9);
    assert.equal(pickBotLevel([10, 14], () => 0.5), 12);
    assert.equal(pickBotLevel([10, 14], () => 0.999), 15);
    // Never below 1; levels still being loaded (0) do not count.
    assert.equal(pickBotLevel([1], () => 0), 1);
    assert.equal(pickBotLevel([0, 20], () => 0.5), 20);
    assert.equal(pickBotLevel([0], () => 0.5), 4);
  });

  it("rejects impossible XP", () => {
    for (const xp of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.throws(() => levelForXp(xp));
    }
  });

  it("counts the games played before levels existed", () => {
    assert.equal(xpFromPastGames({ wins: 5, losses: 3, draws: 1 }), 660);
  });
});
