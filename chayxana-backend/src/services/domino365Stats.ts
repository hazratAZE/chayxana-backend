import { FieldValue, getFirestore } from "firebase-admin/firestore";

export type Domino365StatsTeam = "A" | "B";
export type Domino365StatsOutcome = "win" | "loss" | "draw";

export interface Domino365StatsParticipant {
  uid: string;
  teamId: Domino365StatsTeam;
}

export interface Domino365CompletedGame {
  gameId: string;
  winnerTeamId: Domino365StatsTeam | null;
  scores: { A: number; B: number };
  roundsPlayed: number;
  participants: Domino365StatsParticipant[];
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

function outcomeFor(
  participant: Domino365StatsParticipant,
  winnerTeamId: Domino365StatsTeam | null,
): Domino365StatsOutcome {
  if (winnerTeamId === null) return "draw";
  return participant.teamId === winnerTeamId ? "win" : "loss";
}

/**
 * Writes one completed Domino 365 session into owner-readable profile stats.
 * The private root result document is an idempotency gate keyed by room ID.
 */
export async function recordDomino365CompletedGame(
  game: Domino365CompletedGame,
  database: StatsDatabase = getFirestore() as unknown as StatsDatabase,
  serverTimestamp: () => unknown = () => FieldValue.serverTimestamp(),
): Promise<{ recorded: boolean; playersRecorded: number }> {
  if (!game.gameId || game.gameId.trim().length === 0) {
    throw new Error("A completed Domino 365 game ID is required");
  }
  if (!Number.isSafeInteger(game.scores.A) || game.scores.A < 0 ||
      !Number.isSafeInteger(game.scores.B) || game.scores.B < 0 ||
      !Number.isSafeInteger(game.roundsPlayed) || game.roundsPlayed < 1) {
    throw new Error("Invalid Domino 365 completed game totals");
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
  if (participants.length === 0) return { recorded: false, playersRecorded: 0 };

  const firestore = database;
  const idempotencyRef = firestore.collection("domino365GameResults").doc(game.gameId);
  const playerRefs = participants.map((participant) => ({
    participant,
    statsRef: firestore.collection("domino365Stats").doc(participant.uid),
  }));

  const recorded = await firestore.runTransaction(async (transaction) => {
    const idempotencySnapshot = await transaction.get(idempotencyRef);
    if (idempotencySnapshot.exists) return false;

    // All transaction reads are performed before any write.
    const statsSnapshots = await Promise.all(
      playerRefs.map(({ statsRef }) => transaction.get(statsRef)),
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

    playerRefs.forEach(({ participant, statsRef }, index) => {
      const oldData = statsSnapshots[index].data();
      const previous = {
        gamesPlayed: safeCount(oldData, "gamesPlayed"),
        wins: safeCount(oldData, "wins"),
        losses: safeCount(oldData, "losses"),
        draws: safeCount(oldData, "draws"),
        totalRounds: safeCount(oldData, "totalRounds"),
      };
      const outcome = outcomeFor(participant, game.winnerTeamId);
      const ownScore = game.scores[participant.teamId];
      const opponentScore = game.scores[participant.teamId === "A" ? "B" : "A"];
      const matchRef = statsRef.collection("matches").doc(game.gameId);

      transaction.set(statsRef, {
        uid: participant.uid,
        gamesPlayed: previous.gamesPlayed + 1,
        wins: previous.wins + (outcome === "win" ? 1 : 0),
        losses: previous.losses + (outcome === "loss" ? 1 : 0),
        draws: previous.draws + (outcome === "draw" ? 1 : 0),
        totalRounds: previous.totalRounds + game.roundsPlayed,
        updatedAt: timestamp,
      });
      transaction.create(matchRef, {
        gameId: game.gameId,
        outcome,
        teamId: participant.teamId,
        teamScore: ownScore,
        opponentScore,
        roundsPlayed: game.roundsPlayed,
        completedAt: timestamp,
      });
    });
    return true;
  });

  return { recorded, playersRecorded: recorded ? participants.length : 0 };
}
