import { getFirestore } from "firebase-admin/firestore";
import { fetchProfile, type LeaderboardDatabase, type LeaderboardDocSnapshot } from "./domino365Leaderboard.js";
import { levelFromStats } from "./domino365Stats.js";

export interface GiftLeaderboardEntry {
  rank: number;
  uid: string;
  displayName: string;
  avatarType: "emoji" | "image";
  avatarId: string;
  avatarUrl: string | null;
  level: number;
  /** What all received gifts cost together, in diamonds. */
  giftsValue: number;
  giftsTotal: number;
}

export interface GiftLeaderboardResult {
  entries: GiftLeaderboardEntry[];
  /** The asking player when ranked below the entries. */
  me?: GiftLeaderboardEntry;
}

interface Riches {
  uid: string;
  value: number;
  total: number;
}

function readRiches(doc: LeaderboardDocSnapshot): Riches | null {
  const { value, total } = doc.data() ?? {};
  if (typeof value !== "number" || value <= 0) return null;
  return { uid: doc.id, value, total: typeof total === "number" ? total : 0 };
}

/**
 * Ranks all players by the diamonds others have spent on gifts for them, from
 * the sums `sendGift` keeps in `receivedGifts`.
 */
export async function getGiftLeaderboard(
  options: { limit: number; uid: string },
  database: LeaderboardDatabase = getFirestore() as unknown as LeaderboardDatabase,
): Promise<GiftLeaderboardResult> {
  const received = database.collection("receivedGifts");
  const toEntry = async (item: Riches, rank: number): Promise<GiftLeaderboardEntry> => {
    const [profile, stats] = await Promise.all([
      fetchProfile(database, item.uid),
      database.collection("domino365Stats").doc(item.uid).get(),
    ]);
    return {
      rank,
      uid: item.uid,
      ...profile,
      level: levelFromStats(stats.data()),
      giftsValue: item.value,
      giftsTotal: item.total,
    };
  };

  const snapshot = await received.orderBy("value", "desc").limit(options.limit).get();
  const top = snapshot.docs
    .map(readRiches)
    .filter((item): item is Riches => item !== null)
    .sort((a, b) => b.value - a.value || b.total - a.total || a.uid.localeCompare(b.uid));
  const entries = await Promise.all(top.map((item, index) => toEntry(item, index + 1)));
  if (top.some((item) => item.uid === options.uid)) return { entries };

  const own = readRiches(await received.doc(options.uid).get());
  if (!own) return { entries };
  const richer = (await received.where("value", ">", own.value).count().get()).data().count;
  // Everybody on the list stands above, some of them with an equal value.
  return { entries, me: await toEntry(own, Math.max(richer, top.length) + 1) };
}
