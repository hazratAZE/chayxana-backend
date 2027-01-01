import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { deleteApp, initializeApp, type App } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import type { MulticastMessage } from "firebase-admin/messaging";
import { after, before, beforeEach, describe, it } from "mocha";
import { getDomino365Leaderboard } from "../src/services/domino365Leaderboard.js";
import type { PushMessaging } from "../src/services/pushDelivery.js";
import { settleFinishedWeeks, settleWeek } from "../src/services/weeklyRewards.js";

const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
const isLocalEmulator = Boolean(emulatorHost && /^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(emulatorHost));
const emulatorDescribe = isLocalEmulator ? describe : describe.skip;

emulatorDescribe("weekly rewards (Firestore emulator)", () => {
  const WEEK = "2026-12-28";
  /** Monday 00:00 in Baku after that week. */
  const MIDNIGHT = new Date("2027-01-03T20:00:00Z").getTime();
  let app: App;
  let firestore: Firestore;
  let sent: MulticastMessage[];
  let pushFails: boolean;
  const messaging = {
    async sendEachForMulticast(message: MulticastMessage) {
      if (pushFails) throw new Error("push");
      sent.push(message);
      return { responses: message.tokens.map(() => ({ success: true })), successCount: 1, failureCount: 0 } as any;
    },
  } as PushMessaging;

  before(() => {
    app = initializeApp({ projectId: "demo-weekly-rewards" }, `weekly-${randomUUID()}`);
    firestore = getFirestore(app);
  });
  after(() => deleteApp(app));
  beforeEach(async () => {
    for (const collection of await firestore.listCollections()) await firestore.recursiveDelete(collection);
    sent = [];
    pushFails = false;
  });

  async function player(uid: string, wins: number, { gamesPlayed = wins, week = WEEK, wallet = true, game = "domino365" } = {}) {
    await firestore.doc(`${game}WeeklyStats/${week}/players/${uid}`)
      .set({ uid, wins, losses: 0, draws: 0, gamesPlayed, totalRounds: 1, level: 1 });
    if (wallet) await firestore.doc(`wallets/${uid}`).set({ coins: 10, diamonds: 2 });
    await firestore.doc(`userPushTokens/${uid}/fcmDevices/phone`).set({ uid, fcm_token: `token:${uid}` });
  }
  const coins = async (...uids: string[]) => Promise.all(
    uids.map(async (uid) => (await firestore.doc(`wallets/${uid}`).get()).get("coins")));

  it("pays the first three of the leaderboard exactly once", async () => {
    await player("fourth", 6);
    await player("second", 9, { gamesPlayed: 12 });
    await player("first", 20);
    await player("third", 9, { gamesPlayed: 11 });
    const shown = await getDomino365Leaderboard(
      { period: "weekly", now: new Date(MIDNIGHT - 1) }, firestore as any);
    assert.deepEqual(shown.entries.map((entry) => entry.uid), ["first", "second", "third", "fourth"]);

    // Several servers, or a restart, at the same time.
    const results = await Promise.all([1, 2, 3].map(() => settleWeek(WEEK, firestore)));
    await settleWeek(WEEK, firestore);
    assert.equal(results.filter(Boolean).length, 1);
    assert.deepEqual(await coins("first", "second", "third", "fourth"), [1_010, 510, 260, 10]);
    const entry = (await firestore.doc(`wallets/second/transactions/weekly-reward-${WEEK}`).get()).data()!;
    assert.deepEqual(
      [entry.type, entry.currency, entry.amount, entry.reason, entry.rank],
      ["credit", "coins", 500, "weekly_reward", 2],
    );
    assert.ok(!JSON.stringify((await firestore.doc(`domino365WeeklyStats/${WEEK}`).get()).data()).includes("first"));
  });

  it("asks for five wins and skips a missing wallet without moving the others up", async () => {
    await player("no-wallet", 8, { wallet: false });
    await player("enough", 5);
    await player("too-few", 4);
    assert.deepEqual(await settleWeek(WEEK, firestore), [{ uid: "enough", rank: 2, coins: 500 }]);
    assert.deepEqual(await coins("enough", "too-few"), [510, 10]);
  });

  it("waits until the week is over and catches up after a pause", async () => {
    await player("ann", 7);
    await player("ben", 7, { week: "2026-12-14" });
    const run = (time: number) => settleFinishedWeeks(firestore, messaging, new Date(time));
    await run(MIDNIGHT - 1);
    assert.deepEqual(await coins("ann", "ben"), [10, 1_010]);
    // The last game may still be being saved.
    await run(MIDNIGHT + 9 * 60_000);
    assert.deepEqual(await coins("ann"), [10]);
    await run(MIDNIGHT + 10 * 60_000);
    await run(MIDNIGHT + 60 * 60_000);
    assert.deepEqual(await coins("ann", "ben"), [1_010, 1_010]);
    assert.deepEqual(sent.map((message) => [message.tokens, message.notification?.body]), [
      [["token:ben"], "#1 · +1000 Coin 🪙"], [["token:ann"], "#1 · +1000 Coin 🪙"],
    ]);
  });

  it("pays Domino 101 on its own, also to somebody who won both games", async () => {
    await player("both", 9);
    await player("only365", 7);
    await player("both", 6, { game: "domino101" });
    await player("only101", 8, { game: "domino101" });
    await player("too-few", 4, { game: "domino101" });
    const run = () => settleFinishedWeeks(firestore, messaging, new Date(MIDNIGHT + 3_600_000));
    await Promise.all([run(), run()]);
    await run();
    assert.deepEqual(
      await coins("both", "only365", "only101", "too-few"), [1_510, 510, 1_010, 10]);
    const entries = await firestore.collection("wallets/both/transactions").get();
    assert.deepEqual(
      entries.docs.map((entry) => [entry.get("game"), entry.get("rank"), entry.get("amount")]).sort(),
      [["domino101", 2, 500], ["domino365", 1, 1_000]],
    );
    assert.deepEqual(
      sent.filter((message) => message.tokens[0] === "token:both")
        .map((message) => message.notification?.title).sort(),
      ["🏆 Domino 101", "🏆 Domino 365"],
    );
  });

  it("pays even when the notification fails", async () => {
    pushFails = true;
    await player("ann", 7);
    await settleFinishedWeeks(firestore, messaging, new Date(MIDNIGHT + 3_600_000));
    assert.deepEqual(await coins("ann"), [1_010]);
  });
});
