import assert from "assert";

import {
  settleDomino365Round,
  type Domino365RoundInput,
  type Domino365RoundPlayer,
} from "../../src/games/domino/domino365/Domino365RoundManager.js";

import type { DominoTile } from "../../src/games/domino/shared/DominoTile.js";

let tileIdCounter = 0;

function tile(left: number, right: number): DominoTile {
  const id = `${left}-${right}-${tileIdCounter++}`;
  return {
    id,
    left,
    right,
  };
}

function player(
  playerId: string,
  teamId: "A" | "B",
  hand: DominoTile[]
): Domino365RoundPlayer {
  return { playerId, teamId, hand };
}

function createInput(
  players: Domino365RoundPlayer[],
  endReason: Domino365RoundInput["endReason"],
  scores = { A: 0, B: 0 },
  endgameMode = false
): Domino365RoundInput {
  return {
    players,
    scores,
    endReason,
    endgameMode,
  };
}

describe("Domino365RoundManager", () => {
  it("should award the opponent team's remaining pips when a player finishes", () => {
    const input = createInput(
      [
        player("p1", "A", []),
        player("p2", "A", []),
        player("p3", "B", [tile(0, 6), tile(0, 6)]),
        player("p4", "B", [tile(0, 5)]),
      ],
      { type: "player_finished", playerId: "p1" }
    );

    const result = settleDomino365Round(input);

    assert.equal(result.remainingPips.B, 17);
    assert.equal(result.bonusPoints.A, 15);
    assert.equal(result.scores.A, 15);
    assert.equal(result.bonusReason, "player_finished");
  });

  it("counts a 0-0 that is all alone as 10, and as 0 beside another tile", () => {
    const pips = (third: DominoTile[], fourth: DominoTile[]) => settleDomino365Round(createInput(
      [player("p1", "A", []), player("p2", "A", []), player("p3", "B", third), player("p4", "B", fourth)],
      { type: "player_finished", playerId: "p1" }
    ));
    const alone = pips([tile(0, 0)], [tile(0, 5)]);
    assert.equal(alone.remainingPips.B, 15);
    assert.equal(alone.bonusPoints.A, 15);
    assert.equal(pips([tile(0, 0), tile(0, 1)], [tile(0, 5)]).remainingPips.B, 6);
    // Each hand stands for itself: the other tiles of the partner do not matter.
    assert.equal(pips([tile(0, 0)], [tile(6, 6), tile(5, 6)]).remainingPips.B, 33);
  });

  const tie = (carriedPoints = 0, scores = { A: 0, B: 0 }, endgameMode = false) => ({
    ...createInput(
      [
        player("p1", "A", [tile(6, 6)]), player("p2", "A", []),
        player("p3", "B", [tile(0, 6)]), player("p4", "B", [tile(1, 5)]),
      ],
      { type: "blocked" }, scores, endgameMode
    ),
    carriedPoints,
  });
  const win = (carriedPoints: number, scores = { A: 0, B: 0 }, endgameMode = false) => ({
    ...createInput(
      [
        player("p1", "A", [tile(0, 2)]), player("p2", "A", []),
        player("p3", "B", []), player("p4", "B", [tile(6, 6)]),
      ],
      { type: "player_finished", playerId: "p3" }, scores, endgameMode
    ),
    carriedPoints,
  });

  it("keeps the points of both teams after a blocked tie, again and again", () => {
    const first = settleDomino365Round(tie());
    assert.equal(first.bonusReason, "blocked_tie");
    assert.equal(first.roundWinnerTeamId, null);
    assert.deepEqual(first.scores, { A: 0, B: 0 });
    assert.equal(first.carriedPoints, 24);
    assert.equal(settleDomino365Round(tie(24)).carriedPoints, 48);
  });

  it("adds them to the hand points of the next winner, rounded together", () => {
    const result = settleDomino365Round(win(24));
    // 2 + 24 = 26
    assert.deepEqual(result.bonusPoints, { A: 0, B: 25 });
    assert.equal(result.carriedPointsWon, 24);
    assert.equal(result.carriedPoints, 0);
    assert.deepEqual(settleDomino365Round(win(0)).bonusPoints, { A: 0, B: 0 });
  });

  it("gives them to the winner of a blocked round as well", () => {
    const input = tie(24);
    input.players[0] = player("p1", "A", [tile(0, 4)]);
    const result = settleDomino365Round(input);
    // 12 + 24 = 36
    assert.deepEqual(result.bonusPoints, { A: 35, B: 0 });
    assert.equal(result.carriedPoints, 0);
  });

  it("gives and keeps nothing any more once a team has 300", () => {
    for (const [scores, endgameMode] of [
      [{ A: 310, B: 100 }, true], [{ A: 100, B: 300 }, false],
    ] as const) {
      const won = settleDomino365Round(win(24, { ...scores }, endgameMode));
      assert.deepEqual(won.bonusPoints, { A: 0, B: 0 });
      assert.deepEqual([won.carriedPoints, won.carriedPointsWon], [0, 0]);
      assert.equal(settleDomino365Round(tie(24, { ...scores }, endgameMode)).carriedPoints, 0);
    }
    // Just below it everything still counts, even if it leads beyond 300.
    const won = settleDomino365Round(win(24, { A: 100, B: 295 }));
    assert.deepEqual(won.scores, { A: 100, B: 320 });
  });

  it("decides a blocked round with the 10 points of a lone 0-0", () => {
    const result = settleDomino365Round(createInput(
      [
        player("p1", "A", [tile(0, 0)]), player("p2", "A", [tile(0, 1)]),
        player("p3", "B", [tile(0, 4)]), player("p4", "B", [tile(0, 5)]),
      ],
      { type: "blocked" }
    ));
    // 11 against 9; as plain pips it would have been 1 against 9.
    assert.deepEqual(result.remainingPips, { A: 11, B: 9 });
    assert.equal(result.roundWinnerTeamId, "B");
    assert.deepEqual(result.bonusPoints, { A: 0, B: 10 });
  });

  it("should award the lower-pip team when the round is blocked", () => {
    const input = createInput(
      [
        player("p1", "A", [tile(0, 6)]),
        player("p2", "A", [tile(0, 6)]),
        player("p3", "B", [tile(0, 6), tile(0, 6)]),
        player("p4", "B", [tile(0, 6), tile(0, 1)]),
      ],
      { type: "blocked" }
    );

    const result = settleDomino365Round(input);

    assert.equal(result.remainingPips.A, 12);
    assert.equal(result.remainingPips.B, 19);
    assert.equal(result.bonusPoints.A, 20);
    assert.equal(result.scores.A, 20);
    assert.equal(result.bonusReason, "blocked");
  });

  it("should award no points when blocked teams have equal pips", () => {
    const input = createInput(
      [
        player("p1", "A", [tile(0, 5)]),
        player("p2", "A", [tile(0, 5)]),
        player("p3", "B", [tile(0, 6)]),
        player("p4", "B", [tile(0, 4)]),
      ],
      { type: "blocked" }
    );

    const result = settleDomino365Round(input);

    assert.equal(result.remainingPips.A, 10);
    assert.equal(result.remainingPips.B, 10);
    assert.equal(result.bonusPoints.A, 0);
    assert.equal(result.bonusPoints.B, 0);
    assert.equal(result.bonusReason, "blocked_tie");
  });

  it("should not award hand bonuses in endgame mode", () => {
    const input = createInput(
      [
        player("p1", "A", []),
        player("p2", "A", []),
        player("p3", "B", [tile(0, 6), tile(0, 6)]),
        player("p4", "B", [tile(0, 6)]),
      ],
      { type: "player_finished", playerId: "p1" },
      { A: 310, B: 200 },
      true
    );

    const result = settleDomino365Round(input);

    assert.equal(result.bonusPoints.A, 0);
    assert.equal(result.bonusPoints.B, 0);
    assert.equal(result.scores.A, 310);
    assert.equal(result.bonusReason, "endgame_no_bonus");
    assert.equal(result.endgameMode, true);
  });

  for (const [A, B, bonus] of [
    [310, 100, 0],
    [300, 100, 0],
    [100, 305, 0],
    [299, 100, 15],
    [295, 295, 15],
  ] as const) {
    it(`should award ${bonus} for the hands when moves of the round led to ${A}:${B}`, () => {
      const players = [
        player("p1", "A", []),
        player("p2", "A", [tile(0, 1)]),
        player("p3", "B", [tile(4, 6)]),
        player("p4", "B", [tile(2, 3)]),
      ];
      for (const endReason of [{ type: "player_finished", playerId: "p1" }, { type: "blocked" }] as const) {
        const result = settleDomino365Round(createInput(players, endReason, { A, B }));
        assert.deepEqual(result.bonusPoints, { A: bonus, B: 0 });
        assert.deepEqual(result.scores, { A: A + bonus, B });
        assert.equal(result.bonusReason === "endgame_no_bonus", bonus === 0);
        assert.equal(result.endgameMode, true);
      }
    });
  }

  it("should activate endgame mode when a team reaches 300 after the round", () => {
    const input = createInput(
      [
        player("p1", "A", []),
        player("p2", "A", []),
        player("p3", "B", [tile(0, 5)]),
        player("p4", "B", []),
      ],
      { type: "player_finished", playerId: "p1" },
      { A: 295, B: 200 }
    );

    const result = settleDomino365Round(input);

    assert.equal(result.scores.A, 300);
    assert.equal(result.endgameMode, true);
  });

  it("should declare a winner when a team reaches 365 after the round", () => {
    const input = createInput(
      [
        player("p1", "A", []),
        player("p2", "A", []),
        player("p3", "B", [tile(0, 5)]),
        player("p4", "B", []),
      ],
      { type: "player_finished", playerId: "p1" },
      { A: 365, B: 200 }
    );

    const result = settleDomino365Round(input);

    assert.equal(result.scores.A, 365);
    assert.equal(result.sessionEnded, true);
    assert.equal(result.sessionWinnerTeamId, "A");
  });

  it("should continue to an extra round when both teams reach 365 tied", () => {
    const input = createInput(
      [
        player("p1", "A", []),
        player("p2", "A", []),
        player("p3", "B", []),
        player("p4", "B", []),
      ],
      { type: "player_finished", playerId: "p1" },
      { A: 400, B: 400 },
      true
    );

    const result = settleDomino365Round(input);

    assert.equal(result.sessionEnded, false);
    assert.equal(result.sessionWinnerTeamId, null);
    assert.equal(result.bothTeamsReachedTarget, true);
  });

  for (const [A, B, winner] of [
    [365, 370, null],
    [370, 365, null],
    [365, 360, null],
    [365, 355, "A"],
    [365, 375, "B"],
    [360, 200, null],
    [500, 495, null],
  ] as const) {
    it(`should ${winner ? `let ${winner} win` : "continue"} at ${A}:${B}`, () => {
      const input = createInput(
        [player("p1", "A", []), player("p2", "A", []), player("p3", "B", []), player("p4", "B", [])],
        { type: "player_finished", playerId: "p1" },
        { A, B },
        true
      );
      const result = settleDomino365Round(input);
      assert.equal(result.sessionEnded, winner !== null);
      assert.equal(result.sessionWinnerTeamId, winner);
    });
  }

  it("should award the higher-scoring team when both teams reach 365", () => {
    const input = createInput(
      [
        player("p1", "A", []),
        player("p2", "A", []),
        player("p3", "B", []),
        player("p4", "B", []),
      ],
      { type: "player_finished", playerId: "p1" },
      { A: 410, B: 400 },
      true
    );

    const result = settleDomino365Round(input);

    assert.equal(result.sessionEnded, true);
    assert.equal(result.sessionWinnerTeamId, "A");
    assert.equal(result.bothTeamsReachedTarget, true);
  });

  it("should reject a tile ID repeated across players' hands", () => {
    const duplicatedTile = tile(1, 2);
    const input = createInput(
      [
        player("p1", "A", [duplicatedTile]),
        player("p2", "A", [{ ...duplicatedTile }]),
        player("p3", "B", []),
        player("p4", "B", []),
      ],
      { type: "blocked" }
    );

    assert.throws(() => settleDomino365Round(input), /Duplicate domino tile ID/);
  });

  it("should reject a finishing player who still has tiles", () => {
    const input = createInput(
      [
        player("p1", "A", [tile(1, 2)]),
        player("p2", "A", []),
        player("p3", "B", []),
        player("p4", "B", []),
      ],
      { type: "player_finished", playerId: "p1" }
    );

    assert.throws(
      () => settleDomino365Round(input),
      /empty hand/
    );
  });

  it("should reject a round with fewer than four players", () => {
    const input = createInput(
      [
        player("p1", "A", []),
        player("p2", "A", []),
        player("p3", "B", []),
      ],
      { type: "blocked" }
    );

    assert.throws(
      () => settleDomino365Round(input),
      /exactly 4 players/
    );
  });
});
