import assert from "node:assert/strict";
import {
  chooseDomino101BotMove,
  createDomino101Game,
  drawDomino101Tile,
  passDomino101Turn,
  playDomino101Tile,
  settleDomino101Round,
  startNextDomino101Round,
  type Domino101GameState,
} from "../../src/games/domino/domino101/Domino101Game.js";
import type { DominoTile } from "../../src/games/domino/shared/DominoTile.js";

const setup = [
  { playerId: "a", teamId: "A" as const },
  { playerId: "b", teamId: "B" as const },
];
const t = (id: string): DominoTile => {
  const [left, right] = id.split("-").map(Number);
  return { id, left, right };
};

function seeded(seed: number): () => number {
  let value = seed;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 2 ** 32;
  };
}

/** A round in progress with the given hands; player a is to move. */
function table(a: string[], b: string[], stock: string[] = [], opening: string | null = null) {
  const game = createDomino101Game(setup, seeded(1));
  return {
    ...game,
    players: game.players.map((player, index) => ({
      ...player, hand: (index === 0 ? a : b).map(t),
    })),
    stock: stock.map(t),
    openingTileId: opening,
    currentPlayerIndex: 0,
  } as Domino101GameState;
}
const end = (game: Domino101GameState, value: number) =>
  game.board.openEnds.find((item) => item.value === value)!.id;

describe("Domino 101 game", () => {
  it("deals seven tiles each and keeps fourteen in the stock", () => {
    for (let seed = 0; seed < 50; seed++) {
      const game = createDomino101Game(setup, seeded(seed));
      assert.deepEqual(game.players.map((player) => player.hand.length), [7, 7]);
      assert.equal(game.stock.length, 14);
      const ids = [...game.players.flatMap((player) => player.hand), ...game.stock]
        .map((tile) => tile.id);
      assert.equal(new Set(ids).size, 28);
    }
  });

  it("opens with 1-1, else the next double, 0-0 last, else the lightest tile", () => {
    for (let seed = 0; seed < 300; seed++) {
      const game = createDomino101Game(setup, seeded(seed));
      const held = game.players.flatMap((player) => player.hand.map((tile) => tile.id));
      const double = ["1-1", "2-2", "3-3", "4-4", "5-5", "6-6", "0-0"]
        .find((id) => held.includes(id));
      if (double) assert.equal(game.openingTileId, double);
      else {
        const pips = (id: string) => t(id).left + t(id).right;
        assert.equal(pips(game.openingTileId!), Math.min(...held.map(pips)));
      }
      const starter = game.players[game.currentPlayerIndex];
      assert.ok(starter.hand.some((tile) => tile.id === game.openingTileId));
      const other = starter.hand.find((tile) => tile.id !== game.openingTileId)!;
      assert.throws(() => playDomino101Tile(game, starter.playerId, other.id), /opening move/);
      assert.equal(chooseDomino101BotMove(game)?.tileId, game.openingTileId);
    }
  });

  it("rejects a wrong number of players and partners", () => {
    assert.throws(() => createDomino101Game([setup[0]]), /2 or 4 players/);
    assert.throws(() => createDomino101Game([setup[0], { playerId: "b", teamId: "A" }]), /opponents/);
  });

  it("never opens more than two ends, whatever doubles are played", () => {
    let game = table(["1-1", "1-2", "0-0"], ["1-3", "4-4"]);
    game = playDomino101Tile(game, "a", "1-1");
    game = playDomino101Tile(game, "b", "1-3", game.board.openEnds[0].id);
    game = playDomino101Tile(game, "a", "1-2", end(game, 1));
    assert.equal(game.board.spinner, null);
    assert.deepEqual(game.board.openEnds.map((item) => item.value).sort(), [2, 3]);
  });

  it("draws only without a playable tile and keeps the turn", () => {
    let game = table(["1-1", "5-5", "6-6"], ["0-2", "0-3"], ["4-4", "1-6", "0-0"]);
    game = playDomino101Tile(game, "a", "1-1");
    assert.throws(() => drawDomino101Tile(game, "a"), /turn/);
    assert.throws(() => passDomino101Turn(game, "b"), /draw from the stock/);
    game = drawDomino101Tile(game, "b");
    assert.equal(game.players[game.currentPlayerIndex].playerId, "b");
    assert.equal(chooseDomino101BotMove(game), null);
    game = drawDomino101Tile(game, "b");
    assert.deepEqual(game.players[1].hand.map((tile) => tile.id), ["0-2", "0-3", "4-4", "1-6"]);
    assert.equal(game.stock.length, 1);
    assert.throws(() => drawDomino101Tile(game, "b"), /cannot draw/);
    game = playDomino101Tile(game, "b", "1-6", end(game, 1));
    assert.equal(game.players[game.currentPlayerIndex].playerId, "a");
  });

  it("gives the finisher exactly the pips of the other hand", () => {
    let game = table(["1-1"], ["5-6", "0-2"]);
    game = playDomino101Tile(game, "a", "1-1");
    assert.equal(game.status, "round_ended");
    assert.deepEqual(game.scores, { A: 13, B: 0 });
    assert.equal(game.roundResult?.bonusReason, "player_finished");

    const next = startNextDomino101Round(game, seeded(3));
    assert.equal(next.players[next.currentPlayerIndex].playerId, "a");
    assert.equal(next.openingTileId, null);
    assert.equal(next.stock.length, 14);
    assert.equal(next.roundNumber, 2);
  });

  it("is blocked after both pass: the lighter hand wins, a tie is kept for the next winner", () => {
    const blocked = (b: string[]) => {
      let game = table(["1-1", "2-2"], b);
      game = playDomino101Tile(game, "a", "1-1");
      assert.throws(() => drawDomino101Tile(game, "b"), /empty/);
      game = passDomino101Turn(game, "b");
      assert.equal(game.status, "playing");
      return passDomino101Turn(game, "a");
    };
    const won = blocked(["6-6", "0-5"]);
    assert.deepEqual(won.scores, { A: 17, B: 0 });
    assert.equal(won.roundResult?.bonusReason, "blocked");

    const tie = blocked(["0-4"]);
    assert.deepEqual(tie.scores, { A: 0, B: 0 });
    assert.equal(tie.roundResult?.bonusReason, "blocked_tie");
    // Nobody has won, so the same player starts again.
    const next = startNextDomino101Round(tie);
    assert.equal(next.players[next.currentPlayerIndex].playerId, tie.roundStartingPlayerId);

    // 4 against 4; the next winner gets them on top of the 11 in the other hand.
    assert.equal(tie.carriedPoints, 8);
    assert.equal(next.carriedPoints, 8);
    const won2 = playDomino101Tile(
      { ...table(["1-1"], ["5-6"]), carriedPoints: next.carriedPoints }, "a", "1-1");
    assert.deepEqual(won2.scores, { A: 19, B: 0 });
    assert.equal(won2.roundResult?.carriedPointsWon, 8);
    assert.equal(won2.carriedPoints, 0);
  });

  it("counts 0-0 as 10 when it is all alone, and as 0 otherwise", () => {
    const finish = (b: string[]) =>
      playDomino101Tile(table(["1-1"], b), "a", "1-1").scores;
    assert.deepEqual(finish(["0-0"]), { A: 10, B: 0 });
    assert.deepEqual(finish(["0-0", "0-5"]), { A: 5, B: 0 });

    // Blocked: the lone 0-0 loses against 4 pips.
    let game = table(["1-1", "2-2"], ["0-0"]);
    game = playDomino101Tile(game, "a", "1-1");
    game = passDomino101Turn(passDomino101Turn(game, "b"), "a");
    assert.deepEqual(game.scores, { A: 10, B: 0 });
  });

  it("ends at 101 points", () => {
    const players = table([], ["5-6"]).players;
    const reason = { type: "player_finished", playerId: "a" } as const;
    const short = settleDomino101Round(players, { A: 89, B: 100 }, reason);
    assert.equal(short.sessionEnded, false);
    const won = settleDomino101Round(players, { A: 90, B: 100 }, reason);
    assert.equal(won.sessionEnded, true);
    assert.equal(won.sessionWinnerTeamId, "A");
  });

  const teams = [
    ...setup,
    { playerId: "c", teamId: "A" as const },
    { playerId: "d", teamId: "B" as const },
  ];

  it("deals everything to four players, so 1-1 always opens", () => {
    for (let seed = 0; seed < 50; seed++) {
      const game = createDomino101Game(teams, seeded(seed));
      assert.deepEqual(game.players.map((player) => player.hand.length), [7, 7, 7, 7]);
      assert.equal(game.stock.length, 0);
      assert.equal(game.openingTileId, "1-1");
    }
    assert.throws(() => createDomino101Game(teams.slice(0, 3)), /2 or 4 players/);
    assert.throws(
      () => createDomino101Game([teams[0], teams[2], teams[1], teams[3]]),
      /opponents/,
    );
  });

  /** Four hands in a round in progress; player a is to move. */
  const teamTable = (...hands: string[][]): Domino101GameState => {
    const game = createDomino101Game(teams, seeded(1));
    return {
      ...game,
      players: game.players.map((player, index) => ({ ...player, hand: hands[index].map(t) })),
      openingTileId: null,
      currentPlayerIndex: 0,
    };
  };

  it("gives a team the pips of both opponents, not those of the partner", () => {
    const game = playDomino101Tile(teamTable(["1-1"], ["5-6"], ["6-6"], ["0-2"]), "a", "1-1");
    assert.deepEqual(game.scores, { A: 13, B: 0 });
    assert.equal(startNextDomino101Round(game).players
      .findIndex((player) => player.playerId === "a"), 0);
  });

  it("is blocked among four only after four passes, by team totals", () => {
    let game = teamTable(["1-1", "6-6"], ["0-2"], ["2-3"], ["5-5", "0-5"]);
    game = playDomino101Tile(game, "a", "1-1");
    for (const playerId of ["b", "c", "d"]) {
      game = passDomino101Turn(game, playerId);
      assert.equal(game.status, "playing");
    }
    game = passDomino101Turn(game, "a");
    // 12 + 5 against 2 + 15, although the fullest hand is in team B.
    assert.equal(game.roundResult?.bonusReason, "blocked_tie");

    let won = teamTable(["1-1", "6-6"], ["2-2"], ["0-0"], ["5-5"]);
    won = playDomino101Tile(won, "a", "1-1");
    for (const playerId of ["b", "c", "d", "a"]) won = passDomino101Turn(won, playerId);
    // 12 + 10 for the lone 0-0 against 14; as plain pips team A would have won.
    assert.deepEqual(won.scores, { A: 0, B: 22 });
  });

  for (const players of [setup, teams]) it(`finishes whole games of ${players.length} with bot moves`, () => {
    for (let seed = 0; seed < 100; seed++) {
      const random = seeded(seed);
      let game = createDomino101Game(players, random);
      for (let step = 0; game.status !== "finished"; step++) {
        assert.ok(step < 5000, "the game does not end");
        if (game.status === "round_ended") {
          game = startNextDomino101Round(game, random);
          continue;
        }
        const { playerId } = game.players[game.currentPlayerIndex];
        const move = chooseDomino101BotMove(game);
        game = move
          ? playDomino101Tile(game, playerId, move.tileId, move.endId)
          : game.stock.length > 0
            ? drawDomino101Tile(game, playerId)
            : passDomino101Turn(game, playerId);
        const count = game.stock.length + game.board.tiles.length +
          game.players.reduce((sum, player) => sum + player.hand.length, 0);
        assert.equal(count, 28);
      }
      const winner = game.roundResult!.sessionWinnerTeamId!;
      assert.ok(game.scores[winner] >= 101);
      assert.ok(game.scores[winner === "A" ? "B" : "A"] < 101);
    }
  });
});
