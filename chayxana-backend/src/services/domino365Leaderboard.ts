import { getFirestore } from "firebase-admin/firestore";
import { levelFromStats } from "./domino365Stats.js";
import { DOMINO101_ROOM_TYPE, type DominoRoomType } from "../rooms/Domino365RoomListing.js";
import { gameWeekId, WEEKLY_PLAYERS, WEEKLY_STATS, WEEKLY_STATS_101 } from "./gameWeek.js";

export type LeaderboardPeriod = "weekly" | "all_time";

/** Coins for the first places of a week, and the wins they need at least. */
export const WEEKLY_REWARDS = { coins: [1_000, 500, 250], minWins: 5 } as const;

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
  /** The asking player when ranked below the entries. */
  me?: Domino365LeaderboardEntry;
  /** Only for a week: what its best players receive in the end. */
  rewards?: typeof WEEKLY_REWARDS;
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
  where(field: string, op: ">=" | ">", value: unknown): LeaderboardQuery;
  orderBy(field: string, direction?: "asc" | "desc"): LeaderboardQuery;
  limit(n: number): LeaderboardQuery;
  get(): Promise<LeaderboardQuerySnapshot>;
  /** Counts on the server: far cheaper than reading the documents. */
  count(): { get(): Promise<{ data(): { count: number } }> };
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

function readStats(
  doc: LeaderboardDocSnapshot,
  period: LeaderboardPeriod,
): AggregatedStats | null {
  const data = doc.data();
  const gamesPlayed = nonNegativeInt(data?.gamesPlayed);
  if (gamesPlayed <= 0) return null;
  return {
    uid: typeof data?.uid === "string" && data.uid.trim().length > 0
      ? data.uid.trim()
      : doc.id,
    wins: nonNegativeInt(data?.wins),
    losses: nonNegativeInt(data?.losses),
    draws: nonNegativeInt(data?.draws),
    gamesPlayed,
    totalRounds: nonNegativeInt(data?.totalRounds),
    // The weekly counters say nothing about the XP, so they carry the level.
    level: period === "weekly" ? nonNegativeInt(data?.level) : levelFromStats(data),
  };
}

function compareStanding(a: AggregatedStats, b: AggregatedStats): number {
  if (b.wins !== a.wins) return b.wins - a.wins;
  if (b.gamesPlayed !== a.gamesPlayed) return b.gamesPlayed - a.gamesPlayed;
  if (b.totalRounds !== a.totalRounds) return b.totalRounds - a.totalRounds;
  return a.uid.localeCompare(b.uid);
}

/** The players of one week in exactly the order the leaderboard shows. */
export function rankWeeklyPlayers(
  docs: LeaderboardDocSnapshot[],
): Array<{ uid: string; wins: number }> {
  return docs
    .map((doc) => readStats(doc, "weekly"))
    .filter((item): item is AggregatedStats => item !== null)
    .sort(compareStanding);
}

async function toEntry(
  database: LeaderboardDatabase,
  item: AggregatedStats,
  rank: number,
): Promise<Domino365LeaderboardEntry> {
  const { displayName, avatarType, avatarId, avatarUrl } = await fetchProfile(database, item.uid);
  return {
    rank,
    uid: item.uid,
    displayName,
    avatarType,
    avatarId,
    avatarUrl,
    wins: item.wins,
    losses: item.losses,
    draws: item.draws,
    gamesPlayed: item.gamesPlayed,
    winRate: Math.round((item.wins / item.gamesPlayed) * 100),
    level: item.level,
  };
}

/** The place of a player outside the entries; null for those who have not played. */
async function findOwnPlace(
  uid: string,
  period: LeaderboardPeriod,
  ranked: AggregatedStats[],
  stats: LeaderboardCollectionRef,
): Promise<{ item: AggregatedStats; rank: number } | null> {
  const index = ranked.findIndex((item) => item.uid === uid);
  if (index >= 0) return { item: ranked[index], rank: index + 1 };

  const item = readStats(await stats.doc(uid).get(), period);
  if (!item) return null;
  const better = await stats.where("wins", ">", item.wins).count().get();
  // Everybody in the ranking stands above, some of them with equal wins.
  return { item, rank: Math.max(better.data().count, ranked.length) + 1 };
}

export async function fetchProfile(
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
 * Ranks the players by wins, from the counters `recordDomino365CompletedGame`
 * keeps: `domino365Stats` for all time, one collection per week for `weekly`.
 * Both only sort by one field, so no composite indexes are required. Domino 101
 * has the same collections under its own name, and no weekly rewards.
 */
export async function getDomino365Leaderboard(
  options: {
    /** Domino 365 unless said otherwise. */
    game?: DominoRoomType;
    period: LeaderboardPeriod;
    limit?: number;
    now?: Date;
    /** Whose own place is wanted, even if it is far below. */
    uid?: string;
  },
  database: LeaderboardDatabase = getFirestore() as unknown as LeaderboardDatabase,
): Promise<Domino365LeaderboardResult> {
  const period = options.period;
  const limit = clampLimit(options.limit);
  const now = options.now ?? new Date();
  const is101 = options.game === DOMINO101_ROOM_TYPE;
  const stats = period === "all_time"
    ? database.collection(is101 ? "domino101Stats" : "domino365Stats")
    : database.collection(is101 ? WEEKLY_STATS_101 : WEEKLY_STATS)
      .doc(gameWeekId(now)).collection(WEEKLY_PLAYERS);
  // The level is one for all games; the counters of 101 do not carry it.
  const entryOf = async (item: AggregatedStats, rank: number) => {
    const entry = await toEntry(database, item, rank);
    if (!is101 || period === "weekly") return entry;
    const shared = await database.collection("domino365Stats").doc(item.uid).get();
    return { ...entry, level: levelFromStats(shared.data()) };
  };

  const snapshot = await stats.orderBy("wins", "desc").limit(MAX_SCAN).get();
  const aggregated = snapshot.docs
    .map((doc) => readStats(doc, period))
    .filter((item): item is AggregatedStats => item !== null);

  aggregated.sort(compareStanding);

  const top = aggregated.slice(0, limit);
  const [entries, own] = await Promise.all([
    Promise.all(top.map((item, index) => entryOf(item, index + 1))),
    options.uid ? findOwnPlace(options.uid, period, aggregated, stats) : null,
  ]);
  const me = own && own.rank > top.length
    ? await entryOf(own.item, own.rank)
    : undefined;

  return {
    period,
    entries,
    ...(me ? { me } : {}),
    ...(period === "weekly" && !is101 ? { rewards: WEEKLY_REWARDS } : {}),
    updatedAt: now.toISOString(),
  };
}
