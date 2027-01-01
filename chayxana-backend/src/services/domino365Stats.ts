import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { DOMINO365_ROOM_TYPE, type DominoRoomType } from "../rooms/Domino365RoomListing.js";
import { gameWeekId, WEEKLY_PLAYERS, WEEKLY_STATS } from "./gameWeek.js";
import {
  levelForXp,
  levelRewardCoins,
  xpForGame,
  xpFromPastGames,
} from "./playerLevel.js";

export type Domino365StatsTeam = "A" | "B";
export type Domino365StatsOutcome = "win" | "loss" | "draw";

export interface Domino365StatsParticipant {
  uid: string;
  teamId: Domino365StatsTeam;
}

export interface Domino365CompletedGame {
  /** Domino 365 unless said otherwise. */
  game?: DominoRoomType;
  gameId: string;
  winnerTeamId: Domino365StatsTeam | null;
  scores: { A: number; B: number };
  roundsPlayed: number;
  participants: Domino365StatsParticipant[];
  /** Real players at the start; those who left are no participants any more. */
  realPlayersAtStart: number;
}

/** What a game has changed for one player. */
export interface Domino365PlayerProgress {
  uid: string;
  xpGained: number;
  xp: number;
  previousLevel: number;
  level: number;
  /** The reward for the levels reached; 0 when the wallet cannot be credited. */
  coinsAwarded: number;
}

export interface Domino365RecordResult {
  recorded: boolean;
  playersRecorded: number;
  /** Empty when the game had already been recorded. */
  progress: Domino365PlayerProgress[];
}

interface StatsSnapshot {
  exists: boolean;
  data(): Record<string, unknown> | undefined;
}

interface StatsDocumentReference {
  collection(name: string): { doc(id: string): StatsDocumentReference };
}

interface StatsTransaction {
  get(reference: StatsDocumentReference): Promise<StatsSnapshot>;
  create(reference: StatsDocumentReference, data: Record<string, unknown>): void;
  set(reference: StatsDocumentReference, data: Record<string, unknown>): void;
  update(reference: StatsDocumentReference, data: Record<string, unknown>): void;
}

interface StatsDatabase {
  collection(name: string): { doc(id: string): StatsDocumentReference };
  runTransaction<T>(update: (transaction: StatsTransaction) => Promise<T>): Promise<T>;
}

function safeCount(data: Record<string, unknown> | undefined, field: string): number {
  const value = data?.[field];
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : 0;
}

/** Players from before the levels start with the XP of their past games. */
function xpFromStats(data: Record<string, unknown> | undefined): number {
  return typeof data?.xp === "number"
    ? safeCount(data, "xp")
    : xpFromPastGames({
      wins: safeCount(data, "wins"),
      losses: safeCount(data, "losses"),
      draws: safeCount(data, "draws"),
    });
}

/** The level of a `domino365Stats` document; 1 without one. */
export function levelFromStats(data: Record<string, unknown> | undefined): number {
  return levelForXp(xpFromStats(data)).level;
}

type PlayerLevelLoader = (uid: string) => Promise<number>;

const loadFromFirestore: PlayerLevelLoader = async (uid) => {
  const snapshot = await getFirestore().collection("domino365Stats").doc(uid).get();
  return levelFromStats(snapshot.data());
};
let customLevelLoader: PlayerLevelLoader | null = null;

/** Replaces Firestore in tests. Must stay null in production. */
export function setPlayerLevelLoader(loader: PlayerLevelLoader | null): void {
  customLevelLoader = loader;
}

export function loadPlayerLevel(uid: string): Promise<number> {
  return (customLevelLoader ?? loadFromFirestore)(uid);
}

/** The counters of a player with one more finished game. */
function addGame(
  data: Record<string, unknown> | undefined,
  outcome: Domino365StatsOutcome,
  roundsPlayed: number,
) {
  return {
    gamesPlayed: safeCount(data, "gamesPlayed") + 1,
    wins: safeCount(data, "wins") + (outcome === "win" ? 1 : 0),
    losses: safeCount(data, "losses") + (outcome === "loss" ? 1 : 0),
    draws: safeCount(data, "draws") + (outcome === "draw" ? 1 : 0),
    totalRounds: safeCount(data, "totalRounds") + roundsPlayed,
  };
}

function outcomeFor(
  participant: Domino365StatsParticipant,
  winnerTeamId: Domino365StatsTeam | null,
): Domino365StatsOutcome {
  if (winnerTeamId === null) return "draw";
  return participant.teamId === winnerTeamId ? "win" : "loss";
}

/**
 * Writes one completed session into owner-readable profile stats. The level is
 * one for all games and lives in `domino365Stats`; the counters, which make the
 * Domino 365 leaderboards, are kept apart for Domino 101.
 * The private root result document is an idempotency gate keyed by room ID.
 */
export async function recordDomino365CompletedGame(
  game: Domino365CompletedGame,
  database: StatsDatabase = getFirestore() as unknown as StatsDatabase,
  serverTimestamp: () => unknown = () => FieldValue.serverTimestamp(),
  now: () => Date = () => new Date(),
): Promise<Domino365RecordResult> {
  if (!game.gameId || game.gameId.trim().length === 0) {
    throw new Error("A completed Domino 365 game ID is required");
  }
  if (!Number.isSafeInteger(game.scores.A) || game.scores.A < 0 ||
      !Number.isSafeInteger(game.scores.B) || game.scores.B < 0 ||
      !Number.isSafeInteger(game.roundsPlayed) || game.roundsPlayed < 1) {
    throw new Error("Invalid Domino 365 completed game totals");
  }
  if (!Number.isSafeInteger(game.realPlayersAtStart) ||
      game.realPlayersAtStart < game.participants.length) {
    throw new Error("Invalid number of real Domino 365 players");
  }

  const uniqueParticipants = new Map<string, Domino365StatsParticipant>();
  for (const participant of game.participants) {
    if (!participant.uid || participant.uid.trim().length === 0) {
      throw new Error("A verified Firebase UID is required for game stats");
    }
    if (participant.teamId !== "A" && participant.teamId !== "B") {
      throw new Error("Invalid Domino 365 stats team");
    }
    if (uniqueParticipants.has(participant.uid)) {
      throw new Error("Duplicate Domino 365 stats participant");
    }
    uniqueParticipants.set(participant.uid, participant);
  }

  const participants = [...uniqueParticipants.values()];
  if (participants.length === 0) return { recorded: false, playersRecorded: 0, progress: [] };

  const firestore = database;
  const is365 = (game.game ?? DOMINO365_ROOM_TYPE) === DOMINO365_ROOM_TYPE;
  const idempotencyRef = firestore
    .collection(is365 ? "domino365GameResults" : "domino101GameResults").doc(game.gameId);
  const week = gameWeekId(now());
  const playerRefs = participants.map((participant) => ({
    participant,
    levelRef: firestore.collection("domino365Stats").doc(participant.uid),
    statsRef: firestore.collection(is365 ? "domino365Stats" : "domino101Stats")
      .doc(participant.uid),
    weeklyRef: firestore.collection(WEEKLY_STATS).doc(week)
      .collection(WEEKLY_PLAYERS).doc(participant.uid),
  }));

  const progress = await firestore.runTransaction(async (transaction) => {
    const idempotencySnapshot = await transaction.get(idempotencyRef);
    if (idempotencySnapshot.exists) return null;

    // All transaction reads are performed before any write.
    const levelSnapshots = await Promise.all(
      playerRefs.map(({ levelRef }) => transaction.get(levelRef)),
    );
    const statsSnapshots = is365 ? levelSnapshots : await Promise.all(
      playerRefs.map(({ statsRef }) => transaction.get(statsRef)),
    );
    const weeklySnapshots = is365 ? await Promise.all(
      playerRefs.map(({ weeklyRef }) => transaction.get(weeklyRef)),
    ) : [];
    const results = await Promise.all(
      playerRefs.map(async ({ participant, levelRef, statsRef, weeklyRef }, index) => {
        const oldData = statsSnapshots[index].data();
        const outcome = outcomeFor(participant, game.winnerTeamId);
        // The level of past games is the previous one, so it brings no reward.
        const levelData = levelSnapshots[index].data();
        const previousXp = xpFromStats(levelData);
        const xpGained = xpForGame(outcome, game.realPlayersAtStart);
        const xp = previousXp + xpGained;
        const previousLevel = levelForXp(previousXp).level;
        const level = levelForXp(xp).level;

        const reward = levelRewardCoins(previousLevel, level);
        const walletRef = firestore.collection("wallets").doc(participant.uid);
        const coins = reward > 0
          ? (await transaction.get(walletRef)).data()?.coins
          : undefined;
        // A missing or broken wallet must not cost the player the game result.
        const canCredit = typeof coins === "number" &&
          Number.isSafeInteger(coins) && coins >= 0;
        return {
          participant, levelRef, levelData, statsRef, weeklyRef, outcome, xpGained, xp, previousLevel, level,
          total: addGame(oldData, outcome, game.roundsPlayed),
          thisWeek: addGame(weeklySnapshots[index]?.data(), outcome, game.roundsPlayed),
          credit: canCredit ? { walletRef, coins: coins as number, reward } : null,
        };
      }),
    );

    const timestamp = serverTimestamp();
    transaction.create(idempotencyRef, {
      gameId: game.gameId,
      winnerTeamId: game.winnerTeamId,
      scores: game.scores,
      roundsPlayed: game.roundsPlayed,
      participantUids: participants.map((participant) => participant.uid),
      completedAt: timestamp,
    });

    return results.map((result) => {
      const { participant, statsRef, weeklyRef, outcome, credit } = result;
      transaction.set(statsRef, {
        uid: participant.uid,
        ...result.total,
        ...(is365 ? { xp: result.xp, level: result.level } : {}),
        updatedAt: timestamp,
      });
      if (is365) {
        transaction.set(weeklyRef, {
          uid: participant.uid,
          ...result.thisWeek,
          level: result.level,
          updatedAt: timestamp,
        });
      } else {
        transaction.set(result.levelRef, {
          gamesPlayed: 0, wins: 0, losses: 0, draws: 0, totalRounds: 0,
          ...result.levelData,
          uid: participant.uid,
          xp: result.xp,
          level: result.level,
          updatedAt: timestamp,
        });
      }
      transaction.create(statsRef.collection("matches").doc(game.gameId), {
        gameId: game.gameId,
        outcome,
        teamId: participant.teamId,
        teamScore: game.scores[participant.teamId],
        opponentScore: game.scores[participant.teamId === "A" ? "B" : "A"],
        roundsPlayed: game.roundsPlayed,
        xpGained: result.xpGained,
        completedAt: timestamp,
      });
      if (credit) {
        transaction.update(credit.walletRef, {
          coins: credit.coins + credit.reward,
          updatedAt: timestamp,
        });
        transaction.create(
          credit.walletRef.collection("transactions").doc(`level-reward-${game.gameId}`),
          {
            type: "credit",
            currency: "coins",
            amount: credit.reward,
            reason: "level_reward",
            level: result.level,
            createdAt: timestamp,
          },
        );
      }
      return {
        uid: participant.uid,
        xpGained: result.xpGained,
        xp: result.xp,
        previousLevel: result.previousLevel,
        level: result.level,
        coinsAwarded: credit?.reward ?? 0,
      };
    });
  });

  return {
    recorded: progress !== null,
    playersRecorded: progress?.length ?? 0,
    progress: progress ?? [],
  };
}
