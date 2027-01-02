import {
  createDomino365Board,
  canPlaceDomino365Tile,
  placeDomino365Tile,
  type Domino365Board,
} from "./Domino365Board.js";

import {
  calculateDomino365MoveScore,
  type Domino365ScoreResult,
} from "./Domino365Scoring.js";

import {
  hasReachedEndgame,
  KNOCKOUT_POINTS,
  settleDomino365Knockout,
  settleDomino365Round,
  type Domino365RoundPlayer,
  type Domino365RoundEndReason,
  type Domino365RoundResult,
  type Domino365TeamId,
} from "./Domino365RoundManager.js";

import {
  dealBalancedDominoHands,
} from "../shared/DominoSet.js";

import type { DominoTile } from "../shared/DominoTile.js";

export interface Domino365PlayerSetup {
  playerId: string;
  teamId: Domino365TeamId;
  /** Stable room seat used for same-team starter fallback. */
  seatIndex?: number;
}

export interface Domino365GamePlayer extends Domino365RoundPlayer {
  seatIndex: number;
}

export type Domino365GameStatus =
  | "playing"
  | "round_ended"
  | "finished";

export interface Domino365GameState {
  players: Domino365GamePlayer[];
  board: Domino365Board;

  scores: {
    A: number;
    B: number;
  };

  currentPlayerIndex: number;
  roundStartingPlayerId: string;
  roundStartingTeamId: Domino365TeamId;
  consecutivePasses: number;

  /** Kept for the winner of the next round; see Domino365RoundResult. */
  carriedPoints: number;

  endgameMode: boolean;
  roundNumber: number;
  status: Domino365GameStatus;

  lastMoveScore: Domino365ScoreResult | null;
  roundResult: Domino365RoundResult | null;
}

function validatePlayerSetup(
  players: Domino365PlayerSetup[]
): void {
  if (players.length !== 4) {
    throw new Error("Domino 365 requires exactly 4 players");
  }

  const ids = new Set(players.map((player) => player.playerId));

  if (ids.size !== 4) {
    throw new Error("Duplicate player ID");
  }

  const teamA = players.filter((p) => p.teamId === "A").length;
  const teamB = players.filter((p) => p.teamId === "B").length;

  if (teamA !== 2 || teamB !== 2) {
    throw new Error("Each team must have exactly 2 players");
  }
}

export function createDomino365Game(
  playerSetup: Domino365PlayerSetup[],
  random?: () => number
): Domino365GameState {
  validatePlayerSetup(playerSetup);

  const hands = dealBalancedDominoHands(random);

  const players: Domino365GamePlayer[] = playerSetup.map(
    (player, index) => ({
      playerId: player.playerId,
      teamId: player.teamId,
      seatIndex: player.seatIndex ?? index,
      hand: hands[index],
    })
  );

  const openingTileOwners = players.filter((player) =>
    player.hand.some(isDomino365OpeningTile)
  );
  if (openingTileOwners.length !== 1) {
    throw new Error("The standard domino set must have exactly one 2-3 tile");
  }
  const firstPlayerIndex = players.findIndex(
    (player) => player.playerId === openingTileOwners[0].playerId
  );
  const firstPlayer = players[firstPlayerIndex];

  return {
    players,
    board: createDomino365Board(),

    scores: {
      A: 0,
      B: 0,
    },

    currentPlayerIndex: firstPlayerIndex,
    roundStartingPlayerId: firstPlayer.playerId,
    roundStartingTeamId: firstPlayer.teamId,
    consecutivePasses: 0,
    carriedPoints: 0,

    endgameMode: false,
    roundNumber: 1,
    status: "playing",

    lastMoveScore: null,
    roundResult: null,
  };
}

export function isDomino365OpeningTile(tile: DominoTile): boolean {
  return Math.min(tile.left, tile.right) === 2 &&
    Math.max(tile.left, tile.right) === 3;
}

export function getDomino365CurrentPlayer(
  game: Domino365GameState
): Domino365GamePlayer {
  return game.players[game.currentPlayerIndex];
}

export function hasPlayableDomino365Tile(
  board: Domino365Board,
  hand: DominoTile[]
): boolean {
  if (board.tiles.length === 0) {
    return hand.length > 0;
  }

  return hand.some((tile) =>
    board.openEnds.some((end) =>
      canPlaceDomino365Tile(board, tile, end.id)
    )
  );
}

export interface Domino365PlayableMove {
  tileId: string;
  endId?: string;
}

export function findFirstPlayableDomino365Move(
  board: Domino365Board,
  hand: DominoTile[],
  requireOpeningTile = false
): Domino365PlayableMove | null {
  if (hand.length === 0) return null;

  if (board.tiles.length === 0) {
    if (requireOpeningTile) {
      const openingTile = hand.find(isDomino365OpeningTile);
      return openingTile ? { tileId: openingTile.id } : null;
    }
    return { tileId: hand[0].id };
  }

  for (const tile of hand) {
    for (const end of board.openEnds) {
      if (canPlaceDomino365Tile(board, tile, end.id)) {
        return { tileId: tile.id, endId: end.id };
      }
    }
  }

  return null;
}

function assertGameIsPlaying(game: Domino365GameState): void {
  if (game.status !== "playing") {
    throw new Error("Game is not currently playing");
  }
}

function finishRound(
  game: Domino365GameState,
  players: Domino365GamePlayer[],
  scores: { A: number; B: number },
  endReason: Domino365RoundEndReason
): Domino365GameState {
  const result = settleDomino365Round({
    players,
    scores,
    endReason,
    endgameMode: game.endgameMode,
    carriedPoints: game.carriedPoints,
  });

  return {
    ...game,
    players,
    scores: result.scores,
    carriedPoints: result.carriedPoints,
    endgameMode: result.endgameMode,
    status: result.sessionEnded ? "finished" : "round_ended",
    roundResult: result,
  };
}

export function playDomino365GameTile(
  game: Domino365GameState,
  playerId: string,
  tileId: string,
  endId?: string
): Domino365GameState {
  assertGameIsPlaying(game);

  const currentPlayer = getDomino365CurrentPlayer(game);

  if (currentPlayer.playerId !== playerId) {
    throw new Error("It is not this player's turn");
  }

  const tile = currentPlayer.hand.find(
    (item) => item.id === tileId
  );

  if (!tile) {
    throw new Error("Tile does not belong to this player");
  }

  if (
    game.roundNumber === 1 &&
    game.board.tiles.length === 0 &&
    !isDomino365OpeningTile(tile)
  ) {
    throw new Error("The 2-3 tile must be played as the opening move");
  }

  if (!canPlaceDomino365Tile(game.board, tile, endId)) {
    throw new Error("Invalid tile placement");
  }

  const nextBoard = placeDomino365Tile(
    game.board,
    tile,
    endId
  );

  const nextPlayers = game.players.map((player) => ({
    ...player,
    hand:
      player.playerId === playerId
        ? player.hand.filter((item) => item.id !== tileId)
        : [...player.hand],
  }));

  const scoreResult = calculateDomino365MoveScore(
    nextBoard,
    game.endgameMode
  );

  const nextScores = {
    ...game.scores,
    [currentPlayer.teamId]:
      game.scores[currentPlayer.teamId] + scoreResult.points,
  };

  const nextGame: Domino365GameState = {
    ...game,
    players: nextPlayers,
    board: nextBoard,
    scores: nextScores,
    // Lost the moment a team reaches 300, not only at the end of the round.
    carriedPoints: hasReachedEndgame(nextScores, game.endgameMode)
      ? 0
      : game.carriedPoints,
    currentPlayerIndex: (game.currentPlayerIndex + 1) % 4,
    consecutivePasses: 0,
    lastMoveScore: scoreResult,
    roundResult: null,
  };

  // Comes before the last tile: nothing else counts any more.
  if (scoreResult.points >= KNOCKOUT_POINTS) {
    return {
      ...nextGame,
      status: "finished",
      carriedPoints: 0,
      roundResult: settleDomino365Knockout(
        nextPlayers, nextScores, playerId, game.endgameMode
      ),
    };
  }

  const updatedPlayer = nextPlayers.find(
    (player) => player.playerId === playerId
  )!;

  if (updatedPlayer.hand.length === 0) {
    return finishRound(
      nextGame,
      nextPlayers,
      nextScores,
      {
        type: "player_finished",
        playerId,
      }
    );
  }

  return nextGame;
}

export function passDomino365GameTurn(
  game: Domino365GameState,
  playerId: string
): Domino365GameState {
  assertGameIsPlaying(game);

  const currentPlayer = getDomino365CurrentPlayer(game);

  if (currentPlayer.playerId !== playerId) {
    throw new Error("It is not this player's turn");
  }

  if (
    hasPlayableDomino365Tile(
      game.board,
      currentPlayer.hand
    )
  ) {
    throw new Error("Player has a playable tile and cannot pass");
  }

  const nextPassCount = game.consecutivePasses + 1;

  const nextGame: Domino365GameState = {
    ...game,
    currentPlayerIndex: (game.currentPlayerIndex + 1) % 4,
    consecutivePasses: nextPassCount,
    lastMoveScore: null,
    roundResult: null,
  };

  if (nextPassCount >= 4) {
    return finishRound(
      nextGame,
      game.players,
      game.scores,
      { type: "blocked" }
    );
  }

  return nextGame;
}

export function selectNextRoundStarter(
  game: Domino365GameState,
  nextPlayers: Domino365GamePlayer[]
): Domino365GamePlayer {
  const result = game.roundResult;
  if (!result) throw new Error("Round result is required to start the next round");

  if (result.roundFinisherPlayerId) {
    const finisher = nextPlayers.find(
      (player) => player.playerId === result.roundFinisherPlayerId
    );
    if (!finisher || finisher.teamId !== result.roundWinnerTeamId) {
      throw new Error("Round finisher is not present on the winning team");
    }
    return finisher;
  }

  const targetTeam = result.roundWinnerTeamId ?? game.roundStartingTeamId;
  if (!targetTeam) throw new Error("Next round starting team is unavailable");

  if (!result.roundWinnerTeamId) {
    const previousStarter = nextPlayers.find(
      (player) => player.playerId === game.roundStartingPlayerId
    );
    if (previousStarter?.teamId === targetTeam) return previousStarter;
  }

  const candidates = nextPlayers
    .filter((player) => player.teamId === targetTeam)
    .sort((a, b) => a.seatIndex - b.seatIndex);
  if (candidates.length === 0) {
    throw new Error("No player is available from the next starting team");
  }
  return candidates[0];
}

export function startNextDomino365Round(
  game: Domino365GameState,
  random?: () => number
): Domino365GameState {
  if (game.status === "finished") {
    throw new Error("Game has already finished");
  }

  if (game.status !== "round_ended") {
    throw new Error("Current round has not ended");
  }

  if (!game.roundResult) {
    throw new Error("Round result is required to start the next round");
  }

  const hands = dealBalancedDominoHands(random);

  const nextPlayers: Domino365GamePlayer[] =
    game.players.map((player, index) => ({
      playerId: player.playerId,
      teamId: player.teamId,
      seatIndex: player.seatIndex,
      hand: hands[index],
    }));
  const firstPlayer = selectNextRoundStarter(game, nextPlayers);
  const nextFirstPlayerIndex = nextPlayers.findIndex(
    (player) => player.playerId === firstPlayer.playerId
  );
  if (nextFirstPlayerIndex < 0) {
    throw new Error("Next round starter is not present in the new player list");
  }

  return {
    ...game,

    players: nextPlayers,
    board: createDomino365Board(),

    currentPlayerIndex: nextFirstPlayerIndex,
    roundStartingPlayerId: firstPlayer.playerId,
    roundStartingTeamId: firstPlayer.teamId,

    consecutivePasses: 0,

    roundNumber: game.roundNumber + 1,

    status: "playing",

    lastMoveScore: null,
    roundResult: null,
  };
}
