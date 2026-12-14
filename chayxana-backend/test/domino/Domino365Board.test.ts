import assert from "assert";

import {
  createDomino365Board,
  placeDomino365Tile,
  getDomino365OpenEndsTotal,
  getDomino365LayoutOrder,
} from "../../src/games/domino/domino365/Domino365Board.js";

describe("Domino365Board", () => {
  it("should create an empty board", () => {
    const board = createDomino365Board();

    assert.equal(board.tiles.length, 0);
    assert.equal(board.openEnds.length, 0);
    assert.equal(board.spinner, null);
  });

  it("should create two open ends after the first tile", () => {
    const board = createDomino365Board();

    const next = placeDomino365Tile(
      board,
      { id: "3-3", left: 3, right: 3 }
    );

    assert.equal(next.tiles.length, 1);
    assert.equal(next.openEnds.length, 2);
    assert.equal(next.spinner, null);
  });

  it("should not activate spinner after only one side is connected", () => {
    let board = createDomino365Board();

    board = placeDomino365Tile(
      board,
      { id: "3-3", left: 3, right: 3 }
    );

    const originalEnd = board.openEnds[0];

    board = placeDomino365Tile(
      board,
      { id: "2-3", left: 2, right: 3 },
      originalEnd.id
    );

    assert.equal(board.spinner, null);
    assert.equal(board.openEnds.length, 2);
  });

  it("should activate spinner after both sides are connected", () => {
    let board = createDomino365Board();

    board = placeDomino365Tile(
      board,
      { id: "3-3", left: 3, right: 3 }
    );

    const firstEnd = board.openEnds[0];

    board = placeDomino365Tile(
      board,
      { id: "2-3", left: 2, right: 3 },
      firstEnd.id
    );

    const secondEnd = board.openEnds.find(
      (end) => end.sourceTileId === "3-3"
    )!;

    board = placeDomino365Tile(
      board,
      { id: "3-5", left: 3, right: 5 },
      secondEnd.id
    );

    assert.notEqual(board.spinner, null);
    assert.equal(board.spinner?.tileId, "3-3");
    assert.equal(board.openEnds.length, 4);
  });

  it("should calculate all active open ends", () => {
    let board = createDomino365Board();

    board = placeDomino365Tile(
      board,
      { id: "3-3", left: 3, right: 3 }
    );

    assert.equal(getDomino365OpenEndsTotal(board), 6);
  });

  it("should not modify the original board", () => {
    const original = createDomino365Board();

    const next = placeDomino365Tile(
      original,
      { id: "2-5", left: 2, right: 5 }
    );

    assert.equal(original.tiles.length, 0);
    assert.equal(next.tiles.length, 1);
  });

  it("should assign left and right ports to the first tile", () => {
    let board = createDomino365Board();

    board = placeDomino365Tile(board, {
      id: "3-3",
      left: 3,
      right: 3,
    });

    assert.equal(board.tiles[0].attachment, null);
    assert.equal(board.openEnds[0].portId, "left");
    assert.equal(board.openEnds[1].portId, "right");
  });

  it("should record the correct attachment when connecting to the left port", () => {
    let board = createDomino365Board();

    board = placeDomino365Tile(board, {
      id: "3-3",
      left: 3,
      right: 3,
    });

    const leftEnd = board.openEnds.find(
      (end) => end.portId === "left"
    )!;

    board = placeDomino365Tile(
      board,
      { id: "2-3", left: 2, right: 3 },
      leftEnd.id
    );

    const placedTile = board.tiles[1];

    assert.deepEqual(placedTile.attachment, {
      parentTileId: "3-3",
      parentPortId: "left",
      tilePortId: "right",
    });

    assert.equal(
      board.openEnds.find((end) => end.sourceTileId === "2-3")?.portId,
      "left"
    );
  });

  it("should record the correct attachment when connecting to the right port", () => {
    let board = createDomino365Board();

    board = placeDomino365Tile(board, {
      id: "3-3",
      left: 3,
      right: 3,
    });

    const rightEnd = board.openEnds.find(
      (end) => end.portId === "right"
    )!;

    board = placeDomino365Tile(
      board,
      { id: "3-5", left: 3, right: 5 },
      rightEnd.id
    );

    const placedTile = board.tiles[1];

    assert.deepEqual(placedTile.attachment, {
      parentTileId: "3-3",
      parentPortId: "right",
      tilePortId: "left",
    });

    assert.equal(
      board.openEnds.find((end) => end.sourceTileId === "3-5")?.portId,
      "right"
    );
  });

  it("should provide a stable left-to-right layout order for a simple chain", () => {
    let board = createDomino365Board();
    board = placeDomino365Tile(board, { id: "3-4", left: 3, right: 4 });
    board = placeDomino365Tile(
      board,
      { id: "2-3", left: 2, right: 3 },
      board.openEnds.find((end) => end.portId === "left")!.id
    );
    board = placeDomino365Tile(
      board,
      { id: "4-5", left: 4, right: 5 },
      board.openEnds.find((end) => end.portId === "right")!.id
    );

    assert.deepEqual(getDomino365LayoutOrder(board), [
      "2-3",
      "3-4",
      "4-5",
    ]);
  });

  it("should omit layout order while spinner branches are active", () => {
    let board = createDomino365Board();
    board = placeDomino365Tile(board, { id: "3-3", left: 3, right: 3 });
    const firstEnd = board.openEnds[0];
    board = placeDomino365Tile(
      board,
      { id: "2-3", left: 2, right: 3 },
      firstEnd.id
    );
    const secondEnd = board.openEnds.find(
      (end) => end.sourceTileId === "3-3"
    )!;
    board = placeDomino365Tile(
      board,
      { id: "3-5", left: 3, right: 5 },
      secondEnd.id
    );

    assert.deepEqual(getDomino365LayoutOrder(board), []);
  });

  it("should create two distinct spinner branch ports", () => {
    let board = createDomino365Board();

    board = placeDomino365Tile(board, {
      id: "3-3",
      left: 3,
      right: 3,
    });

    const firstEnd = board.openEnds[0];

    board = placeDomino365Tile(
      board,
      { id: "2-3", left: 2, right: 3 },
      firstEnd.id
    );

    const secondEnd = board.openEnds.find(
      (end) => end.sourceTileId === "3-3"
    )!;

    board = placeDomino365Tile(
      board,
      { id: "3-5", left: 3, right: 5 },
      secondEnd.id
    );

    const spinnerEnds = board.openEnds.filter(
      (end) => end.sourceTileId === "3-3"
    );

    assert.equal(spinnerEnds.length, 2);

    assert.deepEqual(
      spinnerEnds.map((end) => end.portId).sort(),
      ["spinner-branch-1", "spinner-branch-2"]
    );

    assert.equal(
      spinnerEnds.every((end) => !end.countsForSpinnerActivation),
      true
    );
  });

  it("should preserve existing tile attachments without modifying the original board", () => {
    let original = createDomino365Board();

    original = placeDomino365Tile(original, {
      id: "3-3",
      left: 3,
      right: 3,
    });

    const next = placeDomino365Tile(
      original,
      { id: "2-3", left: 2, right: 3 },
      original.openEnds[0].id
    );

    assert.equal(original.tiles.length, 1);
    assert.equal(next.tiles.length, 2);

    assert.equal(original.tiles[0].attachment, null);
    assert.deepEqual(next.tiles[0].attachment, null);

    assert.notEqual(next.tiles[0], original.tiles[0]);
    assert.notEqual(next.openEnds[0], original.openEnds[0]);
  });
});
