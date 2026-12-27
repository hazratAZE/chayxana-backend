import { describe, it } from "mocha";
import assert from "node:assert/strict";

import {
  createDominoSet,
  shuffleDominoSet,
  dealDominoTiles,
  dealBalancedDominoHands,
  isBalancedDominoHand,
} from "../../src/games/domino/shared/DominoSet.js";

describe("DominoSet", () => {
  it("should create exactly 28 unique tiles", () => {
    const tiles = createDominoSet();

    assert.equal(tiles.length, 28);

    const ids = tiles.map((tile) => tile.id);

    assert.equal(new Set(ids).size, 28);
  });

  it("should contain the double-six tile", () => {
    const tiles = createDominoSet();

    assert.ok(tiles.some(
      (tile) => tile.left === 6 && tile.right === 6
    ));
  });

  it("should deal 7 tiles to each of 4 players", () => {
    const fullSet = createDominoSet();
    const tiles = shuffleDominoSet(fullSet);

    const result = dealDominoTiles(tiles, 4, 7);

    assert.equal(result.hands.length, 4);

    for (const hand of result.hands) {
      assert.equal(hand.length, 7);
    }

    assert.equal(result.remaining.length, 0);

    const dealt = result.hands.flat();
    assert.equal(dealt.length, 28);
    assert.equal(new Set(dealt.map((tile) => tile.id)).size, 28);
    assert.deepEqual(
      dealt.map((tile) => tile.id).sort(),
      fullSet.map((tile) => tile.id).sort()
    );
  });

  it("should reject an injected random source outside [0, 1)", () => {
    assert.throws(
      () => shuffleDominoSet(createDominoSet(), () => 1),
      /Random number generator/
    );
  });

  it("should reject an impossible deal", () => {
    const tiles = createDominoSet();

    assert.throws(() => {
      dealDominoTiles(tiles, 4, 8);
    });
  });

  describe("balanced hands", () => {
    const hand = (ids: string) => ids.split(" ").map((id) => {
      const [left, right] = id.split("-").map(Number);
      return { id, left, right };
    });

    it("allows five tiles of a number only together with its double", () => {
      assert.strictEqual(isBalancedDominoHand(hand("6-6 0-6 1-6 2-6 3-6 0-0 1-1")), true);
      assert.strictEqual(isBalancedDominoHand(hand("0-6 1-6 2-6 3-6 0-0 1-1 2-2")), true);
      assert.strictEqual(isBalancedDominoHand(hand("0-6 1-6 2-6 3-6 4-6 0-0 1-1")), false);
      assert.strictEqual(isBalancedDominoHand(hand("6-6 0-6 1-6 2-6 3-6 4-6 0-0")), false);
      assert.strictEqual(isBalancedDominoHand(hand("0-6 1-6 2-6 3-6 4-6 5-6 0-0")), false);
      // The same for every other number, on either side of the tile.
      assert.strictEqual(isBalancedDominoHand(hand("0-3 1-3 2-3 3-4 3-5 0-0 1-1")), false);
      assert.strictEqual(isBalancedDominoHand(hand("3-3 0-3 1-3 3-4 3-5 0-0 1-1")), true);
    });

    it("never deals six tiles of a number, or five without the double", () => {
      for (let deal = 0; deal < 20_000; deal++) {
        const hands = dealBalancedDominoHands();
        assert.deepStrictEqual(hands.map((tiles) => tiles.length), [7, 7, 7, 7]);
        assert.strictEqual(new Set(hands.flat().map((tile) => tile.id)).size, 28);
        for (const tiles of hands) {
          for (let number = 0; number <= 6; number++) {
            const same = tiles.filter((tile) => tile.left === number || tile.right === number);
            const hasDouble = same.some((tile) => tile.left === tile.right);
            assert.ok(same.length <= (hasDouble ? 5 : 4), same.map((tile) => tile.id).join(" "));
          }
        }
      }
    });

    it("shuffles again when the first deal is not balanced", () => {
      let calls = 0;
      const seeded = (seed: number) => () => {
        calls++;
        seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
        return seed / 2_147_483_648;
      };
      let reshuffled = 0;
      for (let seed = 1; seed <= 300; seed++) {
        calls = 0;
        assert.ok(dealBalancedDominoHands(seeded(seed)).every(isBalancedDominoHand));
        if (calls > 27) reshuffled++;
      }
      assert.ok(reshuffled > 0);
    });

    it("does not hang on a random source that never changes", () => {
      for (const value of [0, 0.25, 0.5, 0.999]) {
        assert.ok(dealBalancedDominoHands(() => value).every(isBalancedDominoHand));
      }
    });
  });
});
