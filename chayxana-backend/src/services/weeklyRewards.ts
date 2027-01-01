import { FieldValue, getFirestore, type Firestore } from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";
import { rankWeeklyPlayers, WEEKLY_REWARDS } from "./domino365Leaderboard.js";
import {
  DOMINO101_ROOM_TYPE,
  DOMINO365_ROOM_TYPE,
  DOMINO_GAME_TITLES,
  type DominoRoomType,
} from "../rooms/Domino365RoomListing.js";
import { getFirebaseApp } from "./firebase.js";
import { gameWeekId, WEEKLY_PLAYERS, WEEKLY_STATS, WEEKLY_STATS_101 } from "./gameWeek.js";
import { loadUserTokenTargets, sendPush, type PushMessaging } from "./pushDelivery.js";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
/** A game that ends right at midnight may still be being saved. */
const SETTLE_DELAY_MS = 10 * 60 * 1000;
/** Weeks looked at, in case the server was down for longer. */
const WEEKS_BACK = 4;
const CHECK_INTERVAL_MS = 30 * 60 * 1000;

/** Each game pays the best of its own week, so a player may win both. */
const GAMES: readonly DominoRoomType[] = [DOMINO365_ROOM_TYPE, DOMINO101_ROOM_TYPE];

export interface WeeklyWinner {
  uid: string;
  rank: number;
  coins: number;
}

/**
 * Pays the best players of a finished week, once: the payment and the mark on
 * the week are one transaction. Returns null when it was paid before.
 */
export async function settleWeek(
  week: string,
  firestore: Firestore,
  game: DominoRoomType = DOMINO365_ROOM_TYPE,
): Promise<WeeklyWinner[] | null> {
  const is365 = game === DOMINO365_ROOM_TYPE;
  const weekRef = firestore.collection(is365 ? WEEKLY_STATS : WEEKLY_STATS_101).doc(week);
  // Keeps the name it had before there was a second game.
  const paymentId = is365 ? `weekly-reward-${week}` : `weekly-reward-${game}-${week}`;
  if ((await weekRef.get()).get("settledAt")) return null;

  return firestore.runTransaction(async (transaction) => {
    if ((await transaction.get(weekRef)).get("settledAt")) return null;
    const players = await transaction.get(
      weekRef.collection(WEEKLY_PLAYERS).orderBy("wins", "desc").limit(100),
    );
    const best = rankWeeklyPlayers(players.docs)
      .slice(0, WEEKLY_REWARDS.coins.length)
      .filter((player) => player.wins >= WEEKLY_REWARDS.minWins);
    const wallets = await Promise.all(best.map(({ uid }) =>
      transaction.get(firestore.collection("wallets").doc(uid))));

    const timestamp = FieldValue.serverTimestamp();
    const winners: WeeklyWinner[] = [];
    best.forEach(({ uid }, index) => {
      const balance: unknown = wallets[index].get("coins");
      // Without a usable wallet the others must still get their reward.
      if (typeof balance !== "number" || !Number.isSafeInteger(balance) || balance < 0) return;
      const coins = WEEKLY_REWARDS.coins[index];
      transaction.update(wallets[index].ref, { coins: balance + coins, updatedAt: timestamp });
      transaction.create(wallets[index].ref.collection("transactions").doc(paymentId), {
        type: "credit",
        currency: "coins",
        amount: coins,
        reason: "weekly_reward",
        game,
        week,
        rank: index + 1,
        createdAt: timestamp,
      });
      winners.push({ uid, rank: index + 1, coins });
    });
    // No names here: deleting an account would have to find them.
    transaction.set(weekRef, { settledAt: timestamp, rewarded: winners.length });
    return winners;
  });
}

/** Settles every finished week that is still open, the oldest first. */
export async function settleFinishedWeeks(
  firestore: Firestore,
  messaging: PushMessaging,
  now: Date = new Date(),
): Promise<void> {
  for (let back = WEEKS_BACK; back >= 1; back--) {
    const week = gameWeekId(new Date(now.getTime() - SETTLE_DELAY_MS - back * WEEK_MS));
    for (const game of GAMES) await settleAndNotify(week, game, firestore, messaging);
  }
}

async function settleAndNotify(
  week: string,
  game: DominoRoomType,
  firestore: Firestore,
  messaging: PushMessaging,
): Promise<void> {
  const winners = await settleWeek(week, firestore, game);
  if (!winners) return;
  console.log(`[weekly rewards] ${game} week ${week} settled, ${winners.length} rewarded`);
  for (const { uid, rank, coins } of winners) {
    try {
      // No words that would need a translation.
      await sendPush(
        firestore, messaging, await loadUserTokenTargets(firestore, uid, "systemNotifications"), {
          notification: { title: `🏆 ${DOMINO_GAME_TITLES[game]}`, body: `#${rank} · +${coins} Coin 🪙` },
          data: { type: "weekly_reward", week },
        },
      );
    } catch (error) {
      // The Coins are there and listed in the balance either way.
      console.error("[weekly rewards] push failed:", error);
    }
  }
}

/** Checks now and from time to time; the server may sleep through midnight. */
export function startWeeklyRewards(): void {
  let isRunning = false;
  const check = async () => {
    if (isRunning) return;
    isRunning = true;
    try {
      const app = getFirebaseApp();
      await settleFinishedWeeks(getFirestore(app), getMessaging(app));
    } catch (error) {
      console.error("[weekly rewards] will be tried again:", error);
    } finally {
      isRunning = false;
    }
  };
  void check();
  setInterval(() => void check(), CHECK_INTERVAL_MS).unref();
}
