import { randomInt } from "node:crypto";
import {
  canPlaceDomino365Tile,
  createDomino365Board,
  placeDomino365Tile,
} from "../domino365/Domino365Board.js";
import {
  hasPlayableDomino365Tile,
  selectNextRoundStarter,
  type Domino365GamePlayer,
  type Domino365GameState,
  type Domino365PlayableMove,
  type Domino365PlayerSetup,
} from "../domino365/Domino365Game.js";
import type {
  Domino365RoundEndReason,
  Domino365RoundResult,
  Domino365TeamId,
} from "../domino365/Domino365RoundManager.js";
import { dealBalancedDominoes } from "../shared/DominoSet.js";
import { dominoHandPoints, type DominoTile } from "../shared/DominoTile.js";

/**
 * Domino 101 for two opponents or two teams of two. Everybody gets seven tiles;
 * between two players the other fourteen lie in the stock, among four nothing
 * is left. The table is one line without a spinner. Who cannot play draws until
 * a tile fits, and passes only once the stock is empty. The side that wins a
 * round gets the pips left on the other side; 101 points win the game.
 *
 * A single player is a team of one, so that rooms, scores and prizes work
 * exactly as in Domino 365.
 */
export const DOMINO101_TARGET_SCORE = 101;

export interface Domino101GameState extends Domino365GameState {
  stock: DominoTile[];
  /** The tile that must open the first round; null in all later rounds. */
  openingTileId: string | null;
}

/** 1-1, then the next doubles, 0-0 last; without any double the lightest tile. */
function openingRank(tile: DominoTile): number {
  if (tile.left === tile.right) return tile.left === 0 ? 7 : tile.left;
  return 100 + (tile.left + tile.right) * 10 + Math.max(tile.left, tile.right);
}

export function createDomino101Game(
  setup: Domino365PlayerSetup[],
  random?: () => number
): Domino101GameState {
  if (setup.length !== 2 && setup.length !== 4) {
    throw new Error("Domino 101 requires 2 or 4 players");
  }
  if (new Set(setup.map((player) => player.playerId)).size !== setup.length) {
    throw new Error("Duplicate player ID");
  }
  // Partners sit opposite each other, so the turn alternates between the sides.
  if (setup.some((player, index) =>
    player.teamId === setup[(index + 1) % setup.length].teamId)) {
    throw new Error("Neighbours must be opponents");
  }

  const { hands, remaining } = dealBalancedDominoes(setup.length, random);
  const players: Domino365GamePlayer[] = setup.map((player, index) => ({
    playerId: player.playerId,
    teamId: player.teamId,
    seatIndex: player.seatIndex ?? index,
    hand: hands[index],
  }));
  const openingTile = hands.flat().reduce((best, tile) =>
    openingRank(tile) < openingRank(best) ? tile : best);
  const starter = players.findIndex((player) => player.hand.includes(openingTile));

  return {
    players,
    board: createDomino365Board(),
    stock: remaining,
    openingTileId: openingTile.id,
    scores: { A: 0, B: 0 },
    currentPlayerIndex: starter,
    roundStartingPlayerId: players[starter].playerId,
    roundStartingTeamId: players[starter].teamId,
    consecutivePasses: 0,
    carriedPoints: 0,
    endgameMode: false,
    roundNumber: 1,
    status: "playing",
    lastMoveScore: null,
    roundResult: null,
  };
}

function currentPlayerOf(game: Domino101GameState, playerId: string): Domino365GamePlayer {
  if (game.status !== "playing") throw new Error("Game is not currently playing");
  const player = game.players[game.currentPlayerIndex];
  if (player.playerId !== playerId) throw new Error("It is not this player's turn");
  return player;
}

const nextIndex = (game: Domino101GameState) =>
  (game.currentPlayerIndex + 1) % game.players.length;

function withHand(
  game: Domino101GameState,
  playerId: string,
  hand: DominoTile[]
): Domino365GamePlayer[] {
  return game.players.map((player) =>
    player.playerId === playerId ? { ...player, hand } : player);
}

export function settleDomino101Round(
  players: Domino365GamePlayer[],
  scores: { A: number; B: number },
  endReason: Domino365RoundEndReason,
  kept = 0
): Domino365RoundResult {
  const remainingPips = { A: 0, B: 0 };
  for (const player of players) {
    remainingPips[player.teamId] += dominoHandPoints(player.hand);
  }

  let winner: Domino365TeamId | null = null;
  let finisherId: string | null = null;
  if (endReason.type === "player_finished") {
    const finisher = players.find((player) => player.playerId === endReason.playerId);
    if (!finisher || finisher.hand.length > 0) {
      throw new Error("Finishing player must have an empty hand");
    }
    winner = finisher.teamId;
    finisherId = finisher.playerId;
  } else if (remainingPips.A !== remainingPips.B) {
    winner = remainingPips.A < remainingPips.B ? "A" : "B";
  }

  const bonusPoints = { A: 0, B: 0 };
  // After a tie the points of both sides are kept for whoever wins next.
  if (winner) bonusPoints[winner] = remainingPips[winner === "A" ? "B" : "A"] + kept;
  const newScores = {
    A: scores.A + bonusPoints.A,
    B: scores.B + bonusPoints.B,
  };
  // Only one side scores in a round, so both can never get there at once.
  const sessionEnded = winner !== null && newScores[winner] >= DOMINO101_TARGET_SCORE;

  return {
    scores: newScores,
    bonusPoints,
    remainingPips,
    endgameMode: false,
    sessionEnded,
    sessionWinnerTeamId: sessionEnded ? winner : null,
    carriedPoints: winner ? 0 : kept + remainingPips.A + remainingPips.B,
    carriedPointsWon: winner ? kept : 0,
    bothTeamsReachedTarget: false,
    roundWinnerTeamId: winner,
    roundFinisherPlayerId: finisherId,
    bonusReason: endReason.type === "player_finished"
      ? "player_finished"
      : winner ? "blocked" : "blocked_tie",
  };
}

function finishRound(
  game: Domino101GameState,
  endReason: Domino365RoundEndReason
): Domino101GameState {
  const roundResult = settleDomino101Round(
    game.players, game.scores, endReason, game.carriedPoints
  );
  return {
    ...game,
    scores: roundResult.scores,
    carriedPoints: roundResult.carriedPoints,
    status: roundResult.sessionEnded ? "finished" : "round_ended",
    roundResult,
  };
}

export function playDomino101Tile(
  game: Domino101GameState,
  playerId: string,
  tileId: string,
  endId?: string
): Domino101GameState {
  const player = currentPlayerOf(game, playerId);
  const tile = player.hand.find((item) => item.id === tileId);
  if (!tile) throw new Error("Tile does not belong to this player");
  if (game.board.tiles.length === 0 && game.openingTileId !== null &&
      tile.id !== game.openingTileId) {
    throw new Error(`The ${game.openingTileId} tile must be played as the opening move`);
  }
  if (!canPlaceDomino365Tile(game.board, tile, endId)) {
    throw new Error("Invalid tile placement");
  }

  const hand = player.hand.filter((item) => item.id !== tileId);
  const next: Domino101GameState = {
    ...game,
    players: withHand(game, playerId, hand),
    board: placeDomino365Tile(game.board, tile, endId, { allowSpinner: false }),
    currentPlayerIndex: nextIndex(game),
    consecutivePasses: 0,
    lastMoveScore: null,
    roundResult: null,
  };
  return hand.length === 0
    ? finishRound(next, { type: "player_finished", playerId })
    : next;
}

/** Takes one tile from the stock; the turn stays with the player. */
export function drawDomino101Tile(
  game: Domino101GameState,
  playerId: string
): Domino101GameState {
  const player = currentPlayerOf(game, playerId);
  if (hasPlayableDomino365Tile(game.board, player.hand)) {
    throw new Error("Player has a playable tile and cannot draw");
  }
  if (game.stock.length === 0) throw new Error("The stock is empty");

  const [drawn, ...stock] = game.stock;
  return {
    ...game,
    players: withHand(game, playerId, [...player.hand, drawn]),
    stock,
    lastMoveScore: null,
  };
}

export function passDomino101Turn(
  game: Domino101GameState,
  playerId: string
): Domino101GameState {
  const player = currentPlayerOf(game, playerId);
  if (hasPlayableDomino365Tile(game.board, player.hand)) {
    throw new Error("Player has a playable tile and cannot pass");
  }
  if (game.stock.length > 0) {
    throw new Error("Player must draw from the stock before passing");
  }

  const next: Domino101GameState = {
    ...game,
    currentPlayerIndex: nextIndex(game),
    consecutivePasses: game.consecutivePasses + 1,
    lastMoveScore: null,
    roundResult: null,
  };
  return next.consecutivePasses >= next.players.length
    ? finishRound(next, { type: "blocked" })
    : next;
}

export function startNextDomino101Round(
  game: Domino101GameState,
  random?: () => number
): Domino101GameState {
  if (game.status === "finished") throw new Error("Game has already finished");
  if (game.status !== "round_ended") throw new Error("Current round has not ended");

  const { hands, remaining } = dealBalancedDominoes(game.players.length, random);
  const players = game.players.map((player, index) => ({ ...player, hand: hands[index] }));
  const starter = selectNextRoundStarter(game, players);
  return {
    ...game,
    players,
    board: createDomino365Board(),
    stock: remaining,
    openingTileId: null,
    currentPlayerIndex: players.indexOf(starter),
    roundStartingPlayerId: starter.playerId,
    roundStartingTeamId: starter.teamId,
    consecutivePasses: 0,
    roundNumber: game.roundNumber + 1,
    status: "playing",
    lastMoveScore: null,
    roundResult: null,
  };
}

/** Every legal move of a hand, whoever's turn it is. */
export function legalDomino101Moves(
  game: Domino101GameState,
  hand: DominoTile[]
): Domino365PlayableMove[] {
  if (game.board.tiles.length === 0) {
    return hand
      .filter((tile) => game.openingTileId === null || tile.id === game.openingTileId)
      .map((tile) => ({ tileId: tile.id }));
  }
  return hand.flatMap((tile) =>
    game.board.openEnds
      .filter((end) => canPlaceDomino365Tile(game.board, tile, end.id))
      .map((end) => ({ tileId: tile.id, endId: end.id })));
}

/** A random legal move, or null when the player has to draw or pass. */
export function chooseDomino101BotMove(
  game: Domino101GameState
): Domino365PlayableMove | null {
  const player = game.players[game.currentPlayerIndex];
  const moves = player ? legalDomino101Moves(game, player.hand) : [];
  return moves.length === 0 ? null : moves[randomInt(moves.length)];
}
