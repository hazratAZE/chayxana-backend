import assert from "assert";

import {
  createDomino365Game,
  findFirstPlayableDomino365Move,
  getDomino365CurrentPlayer,
  isDomino365OpeningTile,
  playDomino365GameTile,
  passDomino365GameTurn,
  startNextDomino365Round,
} from "../../src/games/domino/domino365/Domino365Game.js";

import {
  createDomino365Board,
  placeDomino365Tile,
} from "../../src/games/domino/domino365/Domino365Board.js";

import type { Domino365GameState } from "../../src/games/domino/domino365/Domino365Game.js";

import type { DominoTile } from "../../src/games/domino/shared/DominoTile.js";
import { createDominoSet, isBalancedDominoHand } from "../../src/games/domino/shared/DominoSet.js";
import { settleDomino365Round, type Domino365RoundEndReason } from "../../src/games/domino/domino365/Domino365RoundManager.js";
import { chooseDomino365BotMove } from "../../src/games/domino/domino365/Domino365BotStrategy.js";

const setup = [
  { playerId: "p1", teamId: "A" as const },
  { playerId: "p2", teamId: "B" as const },
  { playerId: "p3", teamId: "A" as const },
  { playerId: "p4", teamId: "B" as const },
];

function tile(left: number, right: number, id = `${left}-${right}`): DominoTile {
  return { id, left, right };
}

function seededRandom(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 0x100000000;
  };
}

function makeRoundEnded(
  game: Domino365GameState,
  endReason: Domino365RoundEndReason = { type: "blocked" },
): Domino365GameState {
  const players = game.players.map((player) => ({ ...player, hand: [] }));
  const roundResult = settleDomino365Round({
    players,
    scores: game.scores,
    endReason,
    endgameMode: game.endgameMode,
  });
  return { ...game, players, status: "round_ended", endgameMode: roundResult.endgameMode, roundResult };
}

function assertCompleteDominoInventory(game: Domino365GameState): void {
  const handTiles = game.players.flatMap((player) => player.hand);
  const boardTiles = game.board.tiles.map((placed) => placed.tile);
  const allTiles = [...handTiles, ...boardTiles];
  const allIds = allTiles.map((item) => item.id);
  const expectedIds = createDominoSet().map((item) => item.id).sort();

  assert.equal(allTiles.length, 28, "all 28 tiles must remain in hands or on board");
  assert.equal(new Set(allIds).size, 28, "a tile must not be duplicated between hands and board");
  assert.deepEqual([...allIds].sort(), expectedIds, "no standard tile may be missing or replaced");
}

describe("Domino365 knockout", () => {
  /** Ends at 6-6, 5-5, 4-4 and a 1: 31 together, and 35 once 1-5 is played. */
  function beforeKnockout(hand: DominoTile[]): { game: Domino365GameState; endId: string } {
    let board = createDomino365Board();
    const play = (left: number, right: number, value?: number) => {
      const end = board.openEnds.find((item) => item.value === value);
      board = placeDomino365Tile(board, tile(left, right), end?.id);
    };
    play(0, 0);
    for (const value of [6, 5, 4, 1]) play(0, value, 0);
    for (const value of [6, 5, 4]) play(value, value, value);
    const game = createDomino365Game(setup, seededRandom(1));
    return {
      game: {
        ...game, board, roundNumber: 4, currentPlayerIndex: 1,
        players: game.players.map((player, index) =>
          ({ ...player, hand: index === 1 ? hand : [tile(2, 3 + index)] })),
      },
      endId: board.openEnds.find((end) => end.value === 1)!.id,
    };
  }

  for (const [name, scores, endgameMode, hand] of [
    ["far behind", { A: 340, B: 10 }, true, [tile(1, 5), tile(2, 2)]],
    ["in an even game", { A: 50, B: 50 }, false, [tile(1, 5), tile(2, 2)]],
    ["with the last tile", { A: 340, B: 10 }, false, [tile(1, 5)]],
  ] as const) {
    it(`35 points with one move win at once: ${name}`, () => {
      const { game, endId } = beforeKnockout([...hand]);
      const won = playDomino365GameTile({ ...game, scores, endgameMode }, "p2", "1-5", endId);
      assert.equal(won.status, "finished");
      assert.equal(won.lastMoveScore?.points, 35);
      assert.equal(won.roundResult?.sessionWinnerTeamId, "B");
      assert.equal(won.roundResult?.knockout, true);
      // The tiles of the others bring nothing.
      assert.deepEqual(won.scores, { A: scores.A, B: scores.B + 35 });
      assert.throws(() => startNextDomino365Round(won), /finished/);
      assert.throws(() => passDomino365GameTurn(won, "p3"), /not currently playing/);
    });
  }

  it("30 points, or 35 in two moves, are no knockout", () => {
    const { game } = beforeKnockout([tile(4, 1), tile(2, 2)]);
    const board = { ...game.board, tiles: [...game.board.tiles] };
    // Without the 1 the three doubles make 30.
    board.openEnds = board.openEnds.map((end) => end.value === 1 ? { ...end, value: 4 } : end);
    const next = playDomino365GameTile(
      { ...game, board, scores: { A: 0, B: 5 },
        players: game.players.map((player, index) => index === 1 ? { ...player, hand: [tile(0, 4), tile(2, 2)] } : player) },
      "p2", "0-4", board.openEnds.find((end) => end.value === 4 && end.portId !== undefined && end.sourceTileId === "0-1")!.id,
    );
    assert.equal(next.lastMoveScore?.points, 30);
    assert.equal(next.scores.B, 35);
    assert.equal(next.status, "playing");
  });
});

describe("Domino365 points kept after a tie", () => {
  it("are lost at once when a move brings a team to 300", () => {
    const game = createDomino365Game(setup, seededRandom(1));
    const play = (scoreA: number) => playDomino365GameTile({
      ...game, roundNumber: 2, currentPlayerIndex: 0, carriedPoints: 24, scores: { A: scoreA, B: 0 },
      players: game.players.map((player, index) =>
        index === 0 ? { ...player, hand: [tile(5, 5), tile(0, 1)] } : player),
    }, "p1", "5-5");
    // Opening with 5-5 brings 10.
    assert.deepEqual([play(285).scores.A, play(285).carriedPoints], [295, 24]);
    assert.deepEqual([play(290).scores.A, play(290).carriedPoints], [300, 0]);
  });
});

describe("Domino365Game", () => {
  it("deals balanced hands in the first and in every later round", () => {
    for (let index = 0; index < 1_000; index++) {
      const first = createDomino365Game(setup);
      const next = startNextDomino365Round(makeRoundEnded(first));
      for (const game of [first, next]) {
        assertCompleteDominoInventory(game);
        assert.ok(game.players.every((player) => isBalancedDominoHand(player.hand)));
      }
    }
  });

  it("should create a game and deal 7 tiles to each player", () => {
    const game = createDomino365Game(setup, () => 0);

    assert.equal(game.players.length, 4);
    assert.equal(game.players[0].hand.length, 7);
    assert.equal(game.players[1].hand.length, 7);
    assert.equal(game.players[2].hand.length, 7);
    assert.equal(game.players[3].hand.length, 7);

    const dealtTiles = game.players.flatMap((player) => player.hand);
    assert.equal(dealtTiles.length, 28);
    assert.equal(new Set(dealtTiles.map((item) => item.id)).size, 28);

    assert.equal(game.board.tiles.length, 0);
    assert.equal(game.status, "playing");
    assert.equal(createDominoSet().filter((item) => item.id === "2-3").length, 1);
    assert.equal(game.players[game.currentPlayerIndex].hand.some((item) => item.id === "2-3"), true);
  });

  it("should preserve the complete unique tile inventory through a full round", () => {
    let game = createDomino365Game(setup, () => 0);
    let successfulMoves = 0;

    assertCompleteDominoInventory(game);

    while (game.status === "playing") {
      const currentPlayer = getDomino365CurrentPlayer(game);
      const move = findFirstPlayableDomino365Move(
        game.board,
        currentPlayer.hand,
        game.roundNumber === 1 && game.board.tiles.length === 0,
      );

      if (move) {
        game = playDomino365GameTile(
          game,
          currentPlayer.playerId,
          move.tileId,
          move.endId
        );
        successfulMoves++;
        assertCompleteDominoInventory(game);
      } else {
        game = passDomino365GameTurn(game, currentPlayer.playerId);
        assertCompleteDominoInventory(game);
      }
    }

    assert.ok(successfulMoves > 1, "the round should include several successful moves");
    assert.ok(game.roundResult, "the game engine should produce a round result");
    assert.ok(game.status === "round_ended" || game.status === "finished");
    assertCompleteDominoInventory(game);
  });

  it("starts the first round with the dealt 2-3 owner for every seat", () => {
    const ownerSeats = new Set<number>();
    for (let seed = 1; seed <= 250 && ownerSeats.size < 4; seed++) {
      const game = createDomino365Game(setup, seededRandom(seed));
      const ownerIndex = game.players.findIndex((player) =>
        player.hand.some((item) => item.id === "2-3"),
      );
      assert.notEqual(ownerIndex, -1);
      assert.equal(game.currentPlayerIndex, ownerIndex);
      assert.equal(game.roundStartingPlayerId, game.players[ownerIndex].playerId);
      ownerSeats.add(ownerIndex);
    }
    assert.deepEqual([...ownerSeats].sort(), [0, 1, 2, 3]);
  });

  it("recognizes reversed 3-2 values as the same opening tile", () => {
    assert.equal(isDomino365OpeningTile(tile(3, 2, "2-3")), true);
    const game = createDomino365Game(setup, () => 0);
    const player = getDomino365CurrentPlayer(game);
    player.hand = player.hand.map((item) =>
      item.id === "2-3" ? { ...item, left: 3, right: 2 } : item,
    );
    const played = playDomino365GameTile(game, player.playerId, "2-3");
    assert.equal(played.board.tiles[0].tile.left, 3);
    assert.equal(played.board.tiles[0].tile.right, 2);
  });

  it("should reject a move from the wrong player", () => {
    const game = createDomino365Game(setup, () => 0);
    const active = getDomino365CurrentPlayer(game);
    const inactive = game.players.find((player) => player.playerId !== active.playerId)!;

    assert.throws(
      () => playDomino365GameTile(game, inactive.playerId, inactive.hand[0].id),
      /not this player's turn/
    );
  });

  it("rejects a non-2-3 first move and accepts the required tile", () => {
    const game = createDomino365Game(setup, () => 0);
    const active = getDomino365CurrentPlayer(game);
    const opening = active.hand.find((item) => item.id === "2-3")!;
    const other = active.hand.find((item) => item.id !== "2-3")!;

    assert.throws(
      () => playDomino365GameTile(game, active.playerId, other.id),
      /2-3 tile must be played/
    );
    const nextGame = playDomino365GameTile(game, active.playerId, opening.id);
    assert.equal(nextGame.board.tiles[0].tile.id, "2-3");
    assert.equal(nextGame.players[active.seatIndex].hand.length, 6);
    assert.notEqual(getDomino365CurrentPlayer(nextGame).playerId, active.playerId);
  });

  it("should reject a tile that does not match the selected end", () => {
    const game = createDomino365Game(setup, () => 0);
    const firstPlayer = getDomino365CurrentPlayer(game);
    const firstTile = firstPlayer.hand.find((item) => item.id === "2-3")!;

    const afterFirstMove = playDomino365GameTile(
      game,
      firstPlayer.playerId,
      firstTile.id
    );

    const nextPlayer = getDomino365CurrentPlayer(afterFirstMove);

    const invalidTile = nextPlayer.hand.find(
      (item) =>
        item.left !== firstTile.left &&
        item.left !== firstTile.right &&
        item.right !== firstTile.left &&
        item.right !== firstTile.right
    );

    if (!invalidTile) {
      throw new Error("Test setup could not find an invalid tile");
    }

    assert.throws(
      () =>
        playDomino365GameTile(
          afterFirstMove,
          nextPlayer.playerId,
          invalidTile.id,
          afterFirstMove.board.openEnds[0].id
        ),
      /Invalid tile placement/
    );
  });

  it("should reject passing when the player has a playable tile", () => {
    const game = createDomino365Game(setup, () => 0);

    assert.throws(
      () => passDomino365GameTurn(game, getDomino365CurrentPlayer(game).playerId),
      /cannot pass/
    );
  });

  it("should end the round after four consecutive passes", () => {
    let game = createDomino365Game(setup, () => 0);

    const board = createDomino365Board();

    game = {
      ...game,
      board: placeDomino365Tile(board, tile(0, 1)),
      players: game.players.map((player) => ({
        ...player,
        hand: [{ ...tile(6, 6), id: `${player.playerId}-6-6` }],
      })),
    };

    for (let i = 0; i < 4; i++) {
      const currentPlayer = getDomino365CurrentPlayer(game);

      game = passDomino365GameTurn(
        game,
        currentPlayer.playerId
      );
    }

    assert.equal(game.consecutivePasses, 4);
    assert.equal(game.status, "round_ended");
    assert.equal(game.roundResult?.bonusReason, "blocked_tie");
  });

  it("should finish the round when a player uses the last tile", () => {
    let game: Domino365GameState = createDomino365Game(setup, () => 0);

    game = {
      ...game,
      roundNumber: 2,
      currentPlayerIndex: 0,
      players: [
        { ...game.players[0], hand: [tile(1, 2)] },
        { ...game.players[1], hand: [] },
        { ...game.players[2], hand: [] },
        { ...game.players[3], hand: [tile(0, 5)] },
      ],
    };

    game = playDomino365GameTile(game, "p1", "1-2");

    assert.equal(game.players[0].hand.length, 0);
    assert.equal(game.status, "round_ended");
    assert.equal(game.roundResult?.bonusReason, "player_finished");
    assert.equal(game.scores.A, 5);
  });

  it("should start the next round after the previous round ends", () => {
    let game = createDomino365Game(setup, () => 0);

    game = makeRoundEnded(game, { type: "player_finished", playerId: "p1" });

    const nextGame = startNextDomino365Round(
      game,
      () => 0
    );

    assert.equal(nextGame.roundNumber, 2);
    assert.equal(nextGame.status, "playing");
    assert.equal(nextGame.board.tiles.length, 0);
    assert.equal(nextGame.consecutivePasses, 0);
    assert.equal(nextGame.roundResult, null);
    assert.equal(nextGame.lastMoveScore, null);
  });

  it("starts the next round with the finisher by playerId, even if order changes", () => {
    let game = createDomino365Game(setup, () => 0);
    const finisher = game.players.find((player) => player.teamId === "B")!;
    game = makeRoundEnded(game, { type: "player_finished", playerId: finisher.playerId });
    game.players.reverse();

    const nextGame = startNextDomino365Round(game, () => 0);
    assert.equal(getDomino365CurrentPlayer(nextGame).playerId, finisher.playerId);
    assert.equal(nextGame.roundStartingPlayerId, finisher.playerId);
    assert.equal(nextGame.currentPlayerIndex, nextGame.players.findIndex((p) => p.playerId === finisher.playerId));
    assert.equal(nextGame.roundNumber, 2);
  });

  it("uses the previous starter for a blocked tie, or same-team seat order if absent", () => {
    let game = createDomino365Game(setup, () => 0);
    const previousStarterId = game.roundStartingPlayerId;
    const previousStarterTeam = game.roundStartingTeamId;
    game = makeRoundEnded(game);
    let nextGame = startNextDomino365Round(game, () => 0);
    assert.equal(nextGame.roundStartingPlayerId, previousStarterId);

    const missingStarterGame = {
      ...game,
      players: game.players.map((player) =>
        player.playerId === previousStarterId
          ? { ...player, playerId: "replacement-in-same-seat" }
          : player,
      ),
    };
    nextGame = startNextDomino365Round(missingStarterGame, () => 0);
    const fallback = missingStarterGame.players
      .filter((player) => player.teamId === previousStarterTeam)
      .sort((a, b) => a.seatIndex - b.seatIndex)[0];
    assert.equal(nextGame.roundStartingPlayerId, fallback.playerId);
  });

  it("uses the winning team's lowest seat for a decisive blocked round", () => {
    const game = createDomino365Game(setup, () => 0);
    const players = game.players.map((player) => ({
      ...player,
      hand: player.teamId === "A"
        ? [tile(0, 1, `${player.playerId}-01`)]
        : [tile(0, 6, `${player.playerId}-06`)],
    }));
    const result = settleDomino365Round({
      players, scores: game.scores, endReason: { type: "blocked" }, endgameMode: false,
    });
    assert.equal(result.roundWinnerTeamId, "A");
    const ended = { ...game, players, status: "round_ended" as const, roundResult: result };
    const next = startNextDomino365Round(ended, () => 0);
    const expected = players.filter((player) => player.teamId === "A")
      .sort((a, b) => a.seatIndex - b.seatIndex)[0];
    assert.equal(getDomino365CurrentPlayer(next).playerId, expected.playerId);
  });

  it("should preserve team scores between rounds", () => {
    let game = createDomino365Game(setup, () => 0);

    game = makeRoundEnded({ ...game, scores: { A: 125, B: 90 } }, { type: "player_finished", playerId: "p1" });

    const nextGame = startNextDomino365Round(
      game,
      () => 0
    );

    assert.equal(nextGame.scores.A, 125);
    assert.equal(nextGame.scores.B, 90);
  });

  it("does not require 2-3 in later rounds or in a newly created session", () => {
    let game = createDomino365Game(setup, () => 0);
    const finisher = game.players[0];
    game = makeRoundEnded(game, { type: "player_finished", playerId: finisher.playerId });
    const next = startNextDomino365Round(game, () => 0);
    assert.equal(next.roundNumber, 2);
    const starter = getDomino365CurrentPlayer(next);
    const otherTile = starter.hand.find((item) => item.id !== "2-3")!;
    assert.doesNotThrow(() => playDomino365GameTile(next, starter.playerId, otherTile.id));

    const newSession = createDomino365Game(setup, () => 0);
    assert.equal(newSession.roundNumber, 1);
    assert.equal(getDomino365CurrentPlayer(newSession).hand.some((item) => item.id === "2-3"), true);
  });

  it("makes the bot strategy and timeout fallback play its required 2-3 first", () => {
    const botSetup = setup.map((player, index) => ({
      ...player,
      playerId: index === 2 ? "bot:seat-2" : player.playerId,
    }));
    let game: Domino365GameState | undefined;
    for (let seed = 1; seed <= 250; seed++) {
      const candidate = createDomino365Game(botSetup, seededRandom(seed));
      if (getDomino365CurrentPlayer(candidate).playerId === "bot:seat-2") {
        game = candidate;
        break;
      }
    }
    assert.ok(game, "a deterministic deal should put 2-3 in the bot seat");
    const bot = getDomino365CurrentPlayer(game!);
    assert.equal(chooseDomino365BotMove(game!)?.tileId, "2-3");
    assert.equal(findFirstPlayableDomino365Move(game!.board, bot.hand, true)?.tileId, "2-3");
  });

  for (const [scores, points] of [[{ A: 295, B: 290 }, 10], [{ A: 300, B: 100 }, 0], [{ A: 100, B: 340 }, 0]] as const) {
    it(`opening a round with 5-5 at ${scores.A}:${scores.B} brings ${points} points`, () => {
      const first = createDomino365Game(setup);
      let game = startNextDomino365Round(makeRoundEnded({ ...first, scores }));
      const fives = tile(5, 5);
      game = {
        ...game,
        players: game.players.map((player, index) =>
          index === game.currentPlayerIndex ? { ...player, hand: [fives, tile(1, 2)] } : player),
      };
      const { playerId, teamId } = getDomino365CurrentPlayer(game);
      const next = playDomino365GameTile(game, playerId, fives.id);
      assert.equal(next.lastMoveScore?.points, points);
      assert.equal(next.scores[teamId], scores[teamId] + points);
    });
  }

  it("should preserve endgame mode between rounds", () => {
    let game = createDomino365Game(setup, () => 0);

    game = makeRoundEnded({ ...game, endgameMode: true }, { type: "player_finished", playerId: "p1" });

    const nextGame = startNextDomino365Round(
      game,
      () => 0
    );

    assert.equal(nextGame.endgameMode, true);
  });

  it("should deal 7 new tiles to every player", () => {
    let game = createDomino365Game(setup, () => 0);

    game = makeRoundEnded(game, { type: "player_finished", playerId: "p1" });

    const nextGame = startNextDomino365Round(
      game,
      () => 0
    );

    for (const player of nextGame.players) {
      assert.equal(player.hand.length, 7);
    }

    const allTiles = nextGame.players.flatMap(
      (player) => player.hand
    );

    assert.equal(allTiles.length, 28);
    assert.equal(
      new Set(allTiles.map((tile) => tile.id)).size,
      28
    );
  });

  it("should reject starting a new round while the current round is playing", () => {
    const game = createDomino365Game(setup, () => 0);

    assert.throws(
      () => startNextDomino365Round(game),
      /has not ended/
    );
  });

  it("should reject starting a new round after the session finishes", () => {
    let game = createDomino365Game(setup, () => 0);

    game = {
      ...game,
      status: "finished",
    };

    assert.throws(
      () => startNextDomino365Round(game),
      /already finished/
    );
  });
});
