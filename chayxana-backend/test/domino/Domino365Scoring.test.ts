import assert from "assert";

import {
  createDomino365Board,
  placeDomino365Tile,
} from "../../src/games/domino/domino365/Domino365Board.js";

import {
  calculateDomino365MoveScore,
} from "../../src/games/domino/domino365/Domino365Scoring.js";


describe("Domino365Scoring", () => {
  function createActivatedSpinnerBoard() {
    let board = createDomino365Board();
    board = placeDomino365Tile(board, { id: "3-3", left: 3, right: 3 });
    board = placeDomino365Tile(
      board,
      { id: "0-3", left: 0, right: 3 },
      board.openEnds[0].id
    );
    const remainingDoubleEnd = board.openEnds.find(
      (end) => end.sourceTileId === "3-3"
    )!;
    return placeDomino365Tile(
      board,
      { id: "3-4", left: 3, right: 4 },
      remainingDoubleEnd.id
    );
  }

  it("should award nothing for opening 0-5, but for 0-5 played later", () => {
    let board = createDomino365Board();

    board = placeDomino365Tile(
      board,
      { id: "0-5", left: 0, right: 5 }
    );

    const result = calculateDomino365MoveScore(board);

    assert.equal(result.points, 0);
    assert.equal(result.reason, "no_score");

    // 5 on one end and the double 0 on the other: the usual rule applies again.
    const next = placeDomino365Tile(
      board,
      { id: "0-0", left: 0, right: 0 },
      board.openEnds.find((end) => end.value === 0)!.id
    );
    assert.equal(calculateDomino365MoveScore(next).points, 5);
  });

  it("should award 10 points for opening 5-5", () => {
    let board = createDomino365Board();

    board = placeDomino365Tile(
      board,
      { id: "5-5", left: 5, right: 5 }
    );

    const result = calculateDomino365MoveScore(board);

    assert.equal(result.points, 10);
    assert.equal(result.reason, "opening");
  });

  it("should award nothing for any opening tile in endgame mode", () => {
    for (const [left, right] of [[5, 5], [0, 5], [2, 3]]) {
      const board = placeDomino365Tile(createDomino365Board(), { id: `${left}-${right}`, left, right });
      assert.equal(calculateDomino365MoveScore(board, true).points, 0);
    }
  });

  it("should still award points for later moves in endgame mode", () => {
    let board = placeDomino365Tile(createDomino365Board(), { id: "5-5", left: 5, right: 5 });
    board = placeDomino365Tile(board, { id: "0-5", left: 0, right: 5 }, board.openEnds[0].id);
    assert.equal(calculateDomino365MoveScore(board, true).points, 10);
  });

  it("should not award opening points for 2-3", () => {
    let board = createDomino365Board();

    board = placeDomino365Tile(
      board,
      { id: "2-3", left: 2, right: 3 }
    );

    const result = calculateDomino365MoveScore(board);

    assert.equal(result.openEndsTotal, 5);
    assert.equal(result.points, 0);
  });

  it("should not award opening points for 4-6", () => {
    let board = createDomino365Board();

    board = placeDomino365Tile(
      board,
      { id: "4-6", left: 4, right: 6 }
    );

    const result = calculateDomino365MoveScore(board);

    assert.equal(result.openEndsTotal, 10);
    assert.equal(result.points, 0);
  });

  it("should count an exposed opening double as both halves (6-6 with 3 = 15)", () => {
    let board = createDomino365Board();

    board = placeDomino365Tile(
      board,
      { id: "6-6", left: 6, right: 6 }
    );

    const end = board.openEnds[0];

    board = placeDomino365Tile(
      board,
      { id: "3-6", left: 3, right: 6 },
      end.id
    );

    const result = calculateDomino365MoveScore(board);

    assert.equal(result.openEndsTotal, 15);
    assert.equal(result.points, 15);
    assert.equal(result.reason, "multiple_of_five");
  });

  it("should count a double played on an open end as both halves (6-6 with 3 = 15)", () => {
    let board = createDomino365Board();

    board = placeDomino365Tile(
      board,
      { id: "3-6", left: 3, right: 6 }
    );

    const sixEnd = board.openEnds.find((e) => e.value === 6)!;

    board = placeDomino365Tile(
      board,
      { id: "6-6", left: 6, right: 6 },
      sixEnd.id
    );

    const result = calculateDomino365MoveScore(board);

    assert.equal(result.openEndsTotal, 15);
    assert.equal(result.points, 15);
    assert.equal(result.reason, "multiple_of_five");

    // Once the double is covered by another tile, it no longer counts as 12.
    const doubleEnd = board.openEnds.find((e) => e.sourceTileId === "6-6")!;
    board = placeDomino365Tile(
      board,
      { id: "2-6", left: 2, right: 6 },
      doubleEnd.id
    );

    const afterCovered = calculateDomino365MoveScore(board);
    assert.equal(afterCovered.openEndsTotal, 5);
    assert.equal(afterCovered.points, 5);
    assert.equal(afterCovered.reason, "multiple_of_five");
  });

  it("should award zero for 3-3 opening after 2-3 is attached (6 + 2 = 8)", () => {
    let board = createDomino365Board();

    board = placeDomino365Tile(
      board,
      { id: "3-3", left: 3, right: 3 }
    );

    const end = board.openEnds[0];

    board = placeDomino365Tile(
      board,
      { id: "2-3", left: 2, right: 3 },
      end.id
    );

    const result = calculateDomino365MoveScore(board);

    assert.equal(result.openEndsTotal, 8);
    assert.equal(result.points, 0);
    assert.equal(result.reason, "no_score");
  });

  it("should award zero when open ends do not total a multiple of five", () => {
    let board = createDomino365Board();

    board = placeDomino365Tile(
      board,
      { id: "2-4", left: 2, right: 4 }
    );

    const end = board.openEnds.find((e) => e.value === 4)!;

    board = placeDomino365Tile(
      board,
      { id: "4-6", left: 4, right: 6 },
      end.id
    );

    const result = calculateDomino365MoveScore(board);

    assert.equal(result.openEndsTotal, 8);
    assert.equal(result.points, 0);
  });

  it("does not count unused spinner branches", () => {
    const board = createActivatedSpinnerBoard();

    assert.equal(board.openEnds.length, 4);
    const result = calculateDomino365MoveScore(board);

    // Only the actual left and right chain ends contribute until an arm is used.
    assert.equal(result.openEndsTotal, 4);
    assert.equal(result.points, 0);
  });

  it("counts only the spinner arm that has a placed tile", () => {
    let board = createActivatedSpinnerBoard();
    const upperEnd = board.openEnds.find(
      (end) => end.portId === "spinner-branch-1"
    )!;
    board = placeDomino365Tile(
      board,
      { id: "3-1", left: 3, right: 1 },
      upperEnd.id
    );

    const result = calculateDomino365MoveScore(board);
    assert.equal(result.openEndsTotal, 5);
    assert.equal(result.points, 5);
  });

  it("counts both spinner arms after each has a placed tile", () => {
    let board = createActivatedSpinnerBoard();
    const upperEnd = board.openEnds.find(
      (end) => end.portId === "spinner-branch-1"
    )!;
    board = placeDomino365Tile(
      board,
      { id: "3-1", left: 3, right: 1 },
      upperEnd.id
    );

    const lowerEnd = board.openEnds.find(
      (end) => end.portId === "spinner-branch-2"
    )!;
    board = placeDomino365Tile(
      board,
      { id: "3-0", left: 3, right: 0 },
      lowerEnd.id
    );

    const result = calculateDomino365MoveScore(board);
    assert.equal(result.openEndsTotal, 5);
    assert.equal(result.points, 5);
  });

  it("counts the current endpoint when an active spinner arm is extended", () => {
    let board = createActivatedSpinnerBoard();
    const upperEnd = board.openEnds.find(
      (end) => end.portId === "spinner-branch-1"
    )!;
    board = placeDomino365Tile(
      board,
      { id: "3-1", left: 3, right: 1 },
      upperEnd.id
    );
    const armEnd = board.openEnds.find(
      (end) => end.sourceTileId === "3-1"
    )!;
    board = placeDomino365Tile(
      board,
      { id: "1-2", left: 1, right: 2 },
      armEnd.id
    );

    const result = calculateDomino365MoveScore(board);
    // Main ends total four, the extended active arm ends at two.
    assert.equal(result.openEndsTotal, 6);
    assert.equal(result.points, 0);
  });

  it("should reject scoring an empty board", () => {
    const board = createDomino365Board();

    assert.throws(
      () => calculateDomino365MoveScore(board),
      /empty board/
    );
  });
});
