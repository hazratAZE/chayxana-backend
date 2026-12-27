import { getFirestore } from "firebase-admin/firestore";
import { levelFromStats } from "./domino365Stats.js";

export type LeaderboardPeriod = "weekly" | "all_time";

export interface Domino365LeaderboardEntry {
  rank: number;
  uid: string;
  displayName: string;
  avatarType: "emoji" | "image";
  avatarId: string;
  avatarUrl: string | null;
  wins: number;
  losses: number;
  draws: number;
  gamesPlayed: number;
  winRate: number;
  level: number;
}

export interface Domino365LeaderboardResult {
  period: LeaderboardPeriod;
  entries: Domino365LeaderboardEntry[];
  updatedAt: string;
}

export interface LeaderboardDocSnapshot {
  id: string;
  exists: boolean;
  data(): Record<string, unknown> | undefined;
}

export interface LeaderboardQuerySnapshot {
  docs: LeaderboardDocSnapshot[];
}

export interface LeaderboardQuery {
  where(field: string, op: ">=", value: unknown): LeaderboardQuery;
  orderBy(field: string, direction?: "asc" | "desc"): LeaderboardQuery;
  limit(n: number): LeaderboardQuery;
  get(): Promise<LeaderboardQuerySnapshot>;
}

export interface LeaderboardDocRef {
  get(): Promise<LeaderboardDocSnapshot>;
  collection(name: string): LeaderboardCollectionRef;
}

export interface LeaderboardCollectionRef extends LeaderboardQuery {
  doc(id: string): LeaderboardDocRef;
}

export interface LeaderboardDatabase {
  collection(name: string): LeaderboardCollectionRef;
}

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;
const MAX_SCAN = 100;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function nonNegativeInt(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : 0;
}

function clampLimit(raw: number | undefined): number {
  if (raw === undefined || !Number.isFinite(raw)) return DEFAULT_LIMIT;
  return Math.max(1, Math.min(MAX_LIMIT, Math.floor(raw)));
}

function extractProfile(
  uid: string,
  data: Record<string, unknown> | undefined,
): {
  displayName: string;
  avatarType: "emoji" | "image";
  avatarId: string;
  avatarUrl: string | null;
} {
  const rawName = typeof data?.displayName === "string"
    ? data.displayName.trim()
    : "";
  const displayName = rawName.length > 0 ? rawName : "Oyunçu";
  const avatarType: "emoji" | "image" = data?.avatarType === "image"
    ? "image"
    : "emoji";
  const rawAvatarId = typeof data?.avatarId === "string"
    ? data.avatarId.trim()
    : "";
  const avatarId = rawAvatarId.length > 0 ? rawAvatarId : "👤";
  const rawAvatarUrl = typeof data?.avatarUrl === "string"
    ? data.avatarUrl.trim()
    : "";
  const avatarUrl = avatarType === "image" && rawAvatarUrl.length > 0
    ? rawAvatarUrl
    : null;

  return { displayName, avatarType, avatarId, avatarUrl };
}

interface AggregatedStats {
  uid: string;
  wins: number;
  losses: number;
  draws: number;
  gamesPlayed: number;
  totalRounds: number;
  level: number;
}

async function fetchProfile(
  database: LeaderboardDatabase,
  uid: string,
): Promise<{
  displayName: string;
  avatarType: "emoji" | "image";
  avatarId: string;
  avatarUrl: string | null;
}> {
  const dirSnap = await database.collection("userDirectory").doc(uid).get();
  if (dirSnap.exists && dirSnap.data()) {
    return extractProfile(uid, dirSnap.data());
  }
  const userSnap = await database.collection("users").doc(uid).get();
  if (userSnap.exists && userSnap.data()) {
    return extractProfile(uid, userSnap.data());
  }
  return extractProfile(uid, undefined);
}

/**
 * Queries real Domino 365 player statistics from Firestore via Admin SDK.
 *
 * Uses only single-field queries so no custom Firestore composite indexes
 * are required:
 * - `all_time`: orders `domino365Stats` by `wins` desc.
 * - `weekly`: filters `domino365Stats` by `updatedAt >= now - 7d`, then
 *   aggregates each player's `matches` with `completedAt >= now - 7d`.
 */
export async function getDomino365Leaderboard(
  options: {
    period: LeaderboardPeriod;
    limit?: number;
    now?: Date;
  },
  database: LeaderboardDatabase = getFirestore() as unknown as LeaderboardDatabase,
): Promise<Domino365LeaderboardResult> {
  const period = options.period;
  const limit = clampLimit(options.limit);
  const now = options.now ?? new Date();
  const statsCollection = database.collection("domino365Stats");

  const aggregated: AggregatedStats[] = [];

  if (period === "all_time") {
    const snapshot = await statsCollection
      .orderBy("wins", "desc")
      .limit(MAX_SCAN)
      .get();

    for (const doc of snapshot.docs) {
      const data = doc.data();
      const uid = typeof data?.uid === "string" && data.uid.trim().length > 0
        ? data.uid.trim()
        : doc.id;
      const gamesPlayed = nonNegativeInt(data?.gamesPlayed);
      if (gamesPlayed <= 0) continue;

      aggregated.push({
        uid,
        wins: nonNegativeInt(data?.wins),
        losses: nonNegativeInt(data?.losses),
        draws: nonNegativeInt(data?.draws),
        gamesPlayed,
        totalRounds: nonNegativeInt(data?.totalRounds),
        level: levelFromStats(data),
      });
    }
  } else {
    const weekStart = new Date(now.getTime() - WEEK_MS);
    const snapshot = await statsCollection
      .where("updatedAt", ">=", weekStart)
      .orderBy("updatedAt", "desc")
      .limit(MAX_SCAN)
      .get();

    const perPlayer = await Promise.all(
      snapshot.docs.map(async (doc) => {
        const data = doc.data();
        const uid = typeof data?.uid === "string" && data.uid.trim().length > 0
          ? data.uid.trim()
          : doc.id;
        const matchesSnap = await statsCollection
          .doc(doc.id)
          .collection("matches")
          .where("completedAt", ">=", weekStart)
          .get();

        let wins = 0;
        let losses = 0;
        let draws = 0;
        let gamesPlayed = 0;
        let totalRounds = 0;

        for (const matchDoc of matchesSnap.docs) {
          const matchData = matchDoc.data();
          const outcome = matchData?.outcome;
          gamesPlayed += 1;
          if (outcome === "win") wins += 1;
          else if (outcome === "loss") losses += 1;
          else if (outcome === "draw") draws += 1;
          totalRounds += nonNegativeInt(matchData?.roundsPlayed);
        }

        if (gamesPlayed === 0) return null;
        return {
          uid, wins, losses, draws, gamesPlayed, totalRounds,
          level: levelFromStats(data),
        };
      }),
    );

    for (const item of perPlayer) {
      if (item !== null) aggregated.push(item);
    }
  }

  aggregated.sort((a, b) => {
    if (b.wins !== a.wins) return b.wins - a.wins;
    if (b.gamesPlayed !== a.gamesPlayed) return b.gamesPlayed - a.gamesPlayed;
    if (b.totalRounds !== a.totalRounds) return b.totalRounds - a.totalRounds;
    return a.uid.localeCompare(b.uid);
  });

  const top = aggregated.slice(0, limit);
  const profiles = await Promise.all(
    top.map((item) => fetchProfile(database, item.uid)),
  );

  const entries: Domino365LeaderboardEntry[] = top.map((item, index) => ({
    rank: index + 1,
    uid: item.uid,
    displayName: profiles[index].displayName,
    avatarType: profiles[index].avatarType,
    avatarId: profiles[index].avatarId,
    avatarUrl: profiles[index].avatarUrl,
    wins: item.wins,
    losses: item.losses,
    draws: item.draws,
    gamesPlayed: item.gamesPlayed,
    winRate: item.gamesPlayed > 0
      ? Math.round((item.wins / item.gamesPlayed) * 100)
      : 0,
    level: item.level,
  }));

  return {
    period,
    entries,
    updatedAt: now.toISOString(),
  };
}
