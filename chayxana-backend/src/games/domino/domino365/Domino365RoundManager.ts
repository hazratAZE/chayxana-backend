import { dominoHandPoints, type DominoTile } from "../shared/DominoTile.js";

export type Domino365TeamId = "A" | "B";

export interface Domino365RoundPlayer {
  playerId: string;
  teamId: Domino365TeamId;
  hand: DominoTile[];
}

export type Domino365RoundEndReason =
  | {
      type: "player_finished";
      playerId: string;
    }
  | {
      type: "blocked";
    };

export interface Domino365RoundInput {
  players: Domino365RoundPlayer[];

  // Raund başlamazdan əvvəlki ümumi komanda xalları.
  scores: {
    A: number;
    B: number;
  };

  endReason: Domino365RoundEndReason;

  // Əvvəlki raundda 300 xal qaydası aktivləşibsə true.
  endgameMode: boolean;

  /** Kept from blocked rounds that ended in a tie; 0 by default. */
  carriedPoints?: number;
}

export interface Domino365RoundResult {
  scores: {
    A: number;
    B: number;
  };

  bonusPoints: {
    A: number;
    B: number;
  };

  remainingPips: {
    A: number;
    B: number;
  };

  endgameMode: boolean;

  sessionEnded: boolean;
  sessionWinnerTeamId: Domino365TeamId | null;
  bothTeamsReachedTarget: boolean;

  /** Winner of this round; null for a blocked tie. */
  roundWinnerTeamId: Domino365TeamId | null;
  /** Player whose final tile ended the round, when applicable. */
  roundFinisherPlayerId: string | null;

  bonusReason:
    | "player_finished"
    | "blocked"
    | "blocked_tie"
    | "endgame_no_bonus"
    | "knockout";

  /**
   * Kept for the winner of the next round: after a blocked tie the points of
   * both sides, on top of what was kept before.
   */
  carriedPoints: number;
  /** What the winner of this round got of them, before any rounding. */
  carriedPointsWon: number;

  /** The match was won by a single move, whatever the scores. */
  knockout?: boolean;
}

function roundToNearestFive(value: number): number {
  return Math.round(value / 5) * 5;
}

function calculateTeamRemainingPips(
  players: Domino365RoundPlayer[]
): { A: number; B: number } {
  const result = { A: 0, B: 0 };
  const tileIds = new Set<string>();

  for (const player of players) {
    for (const tile of player.hand) {
      if (!tile.id || tileIds.has(tile.id)) {
        throw new Error("Duplicate domino tile ID");
      }
      tileIds.add(tile.id);

      if (
        !Number.isInteger(tile.left) ||
        !Number.isInteger(tile.right) ||
        tile.left < 0 ||
        tile.left > 6 ||
        tile.right < 0 ||
        tile.right > 6
      ) {
        throw new Error("Invalid domino tile");
      }
    }
    result[player.teamId] += dominoHandPoints(player.hand);
  }

  return result;
}

function validateInput(input: Domino365RoundInput): void {
  if (input.players.length !== 4) {
    throw new Error("Domino 365 requires exactly 4 players");
  }

  const playerIds = new Set(
    input.players.map((player) => player.playerId)
  );

  if (playerIds.size !== 4) {
    throw new Error("Duplicate player ID");
  }

  const teamAPlayers = input.players.filter(
    (player) => player.teamId === "A"
  ).length;

  const teamBPlayers = input.players.filter(
    (player) => player.teamId === "B"
  ).length;

  if (teamAPlayers !== 2 || teamBPlayers !== 2) {
    throw new Error("Each team must have exactly 2 players");
  }

  if (
    !Number.isFinite(input.scores.A) ||
    !Number.isFinite(input.scores.B) ||
    input.scores.A < 0 ||
    input.scores.B < 0
  ) {
    throw new Error("Invalid team scores");
  }

  if (input.endReason.type === "player_finished") {
    const finishingPlayerId = input.endReason.playerId;
    const player = input.players.find(
      (item) => item.playerId === finishingPlayerId
    );

    if (!player) {
      throw new Error("Finishing player does not exist");
    }

    if (player.hand.length !== 0) {
      throw new Error("Finishing player must have an empty hand");
    }
  }
}

/** From here on neither the tiles left in the hands nor an opening tile count. */
const ENDGAME_SCORE = 300;

/** How far ahead a team with 365 points or more must be to win the match. */
const WINNING_LEAD = 10;

/**
 * A move worth this many points wins the match at once, whatever the scores. It
 * is also the most a move can bring: the open ends never add up to 40.
 */
export const KNOCKOUT_POINTS = 35;

/** Ends the match for the team of `playerId`. The tiles in the hands bring nothing. */
export function settleDomino365Knockout(
  players: Domino365RoundPlayer[],
  scores: { A: number; B: number },
  playerId: string,
  endgameMode: boolean
): Domino365RoundResult {
  const winner = players.find((player) => player.playerId === playerId);
  if (!winner) throw new Error("Winning player does not exist");
  return {
    scores: { ...scores },
    bonusPoints: { A: 0, B: 0 },
    remainingPips: calculateTeamRemainingPips(players),
    endgameMode,
    sessionEnded: true,
    sessionWinnerTeamId: winner.teamId,
    bothTeamsReachedTarget: false,
    roundWinnerTeamId: winner.teamId,
    roundFinisherPlayerId: null,
    bonusReason: "knockout",
    carriedPoints: 0,
    carriedPointsWon: 0,
    knockout: true,
  };
}

export function settleDomino365Round(
  input: Domino365RoundInput
): Domino365RoundResult {
  validateInput(input);

  const remainingPips = calculateTeamRemainingPips(
    input.players
  );

  let roundWinnerTeamId: Domino365TeamId | null = null;
  let roundFinisherPlayerId: string | null = null;

  if (input.endReason.type === "player_finished") {
    const finishingPlayerId = input.endReason.playerId;
    const finisher = input.players.find(
      (player) => player.playerId === finishingPlayerId
    )!;
    roundWinnerTeamId = finisher.teamId;
    roundFinisherPlayerId = finisher.playerId;
  } else if (remainingPips.A < remainingPips.B) {
    roundWinnerTeamId = "A";
  } else if (remainingPips.B < remainingPips.A) {
    roundWinnerTeamId = "B";
  }

  const bonusPoints = {
    A: 0,
    B: 0,
  };
  const kept = input.carriedPoints ?? 0;
  // Somebody has won the round: what was kept goes to the winner.
  const carriedPointsWon = roundWinnerTeamId ? kept : 0;
  let carriedPoints = kept - carriedPointsWon;

  let bonusReason: Domino365RoundResult["bonusReason"];

  // Komandalardan biri 300 xala çatıbsa (bu raundun gedişləri ilə də),
  // əldə qalan daşlara görə heç bir komandaya bonus verilmir.
  if (
    input.endgameMode ||
    input.scores.A >= ENDGAME_SCORE ||
    input.scores.B >= ENDGAME_SCORE
  ) {
    bonusReason = "endgame_no_bonus";
    // The points kept were won before the 300, so they are still paid out.
    if (roundWinnerTeamId) {
      bonusPoints[roundWinnerTeamId] = roundToNearestFive(carriedPointsWon);
    }
  } else if (input.endReason.type === "player_finished") {
    const finishingPlayerId = input.endReason.playerId;
    const finishingPlayer = input.players.find(
      (player) => player.playerId === finishingPlayerId
    )!;

    const winningTeam = finishingPlayer.teamId;
    const losingTeam: Domino365TeamId =
      winningTeam === "A" ? "B" : "A";

    bonusPoints[winningTeam] = roundToNearestFive(
      remainingPips[losingTeam] + carriedPointsWon
    );

    bonusReason = "player_finished";
  } else {
    // Bloklanmış raund: daha az pip qalan komanda qalibdir.
    if (remainingPips.A < remainingPips.B) {
      bonusPoints.A = roundToNearestFive(remainingPips.B + carriedPointsWon);
      bonusReason = "blocked";
    } else if (remainingPips.B < remainingPips.A) {
      bonusPoints.B = roundToNearestFive(remainingPips.A + carriedPointsWon);
      bonusReason = "blocked";
    } else {
      // Bərabərlikdə hər iki tərəfin xalı növbəti raundun qalibi üçün saxlanılır.
      carriedPoints += remainingPips.A + remainingPips.B;
      bonusReason = "blocked_tie";
    }
  }

  const scores = {
    A: input.scores.A + bonusPoints.A,
    B: input.scores.B + bonusPoints.B,
  };

  // 300 xal həddi raund bitdikdən sonra yoxlanılır.
  const endgameMode =
    input.endgameMode ||
    scores.A >= ENDGAME_SCORE ||
    scores.B >= ENDGAME_SCORE;

  // 365 xal həddi də raundun yekun hesabından sonra yoxlanılır.
  const teamAReachedTarget = scores.A >= 365;
  const teamBReachedTarget = scores.B >= 365;

  const bothTeamsReachedTarget =
    teamAReachedTarget && teamBReachedTarget;

  // 365 points alone do not win: the leader must be at least 10 points ahead.
  // Otherwise the match proceeds to another ready-gated round.
  const sessionEnded =
    (teamAReachedTarget || teamBReachedTarget) &&
    Math.abs(scores.A - scores.B) >= WINNING_LEAD;

  let sessionWinnerTeamId: Domino365TeamId | null = null;

  if (sessionEnded && scores.A > scores.B) {
    sessionWinnerTeamId = "A";
  } else if (sessionEnded && scores.B > scores.A) {
    sessionWinnerTeamId = "B";
  }

  return {
    scores,
    bonusPoints,
    remainingPips,
    endgameMode,
    sessionEnded,
    sessionWinnerTeamId,
    bothTeamsReachedTarget,
    roundWinnerTeamId,
    roundFinisherPlayerId,
    bonusReason,
    carriedPoints,
    carriedPointsWon,
  };
}
