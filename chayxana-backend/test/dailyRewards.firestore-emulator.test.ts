import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  initializeApp,
  deleteApp,
  type App,
} from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { describe, it, before, after } from "mocha";
import {
  claimDailyReward,
  DailyRewardCooldownError,
  type DailyRewardDatabaseLike,
  type DailyRewardTransactionLike,
} from "../src/services/dailyRewards.js";

const PROJECT_ID = "demo-daily-rewards";
const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
const isLocalEmulator = Boolean(
  emulatorHost && /^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(emulatorHost),
);
const emulatorDescribe = isLocalEmulator ? describe : describe.skip;

if (emulatorHost && !isLocalEmulator) {
  console.warn("Skipping Daily Rewards emulator tests: emulator host is not loopback.");
}

emulatorDescribe("Daily Rewards Firestore Emulator concurrency", () => {
  let app: App;
  const databaseInstances: ReturnType<typeof getFirestore>[] = [];

  before(async () => {
    app = initializeApp(
      { projectId: PROJECT_ID },
      `daily-rewards-emulator-${randomUUID()}`,
    );
    const firestore = getFirestore(app);
    databaseInstances.push(firestore);

    // This write/read probe is intentionally performed through Firebase Admin
    // after enforcing a loopback emulator host and a demo-only project ID.
    const probe = firestore.collection("__emulator_health").doc(randomUUID());
    await probe.set({ emulator: true });
    const snapshot = await probe.get();
    assert.equal(snapshot.get("emulator"), true);
    await probe.delete();
  });

  after(async () => {
    await deleteApp(app);
  });

  async function runParallelClaims(claimCount: number): Promise<void> {
    const firestore = databaseInstances[0];
    const uid = `daily-reward-emulator-${claimCount}-${randomUUID()}`;
    const wallet = firestore.collection("wallets").doc(uid);
    await wallet.set({
      coins: 125,
      diamonds: 9,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });

    let transactionCallbackInvocations = 0;
    const database: DailyRewardDatabaseLike = {
      collection: (name) =>
        firestore.collection(name) as unknown as ReturnType<DailyRewardDatabaseLike["collection"]>,
      runTransaction: (callback) =>
        firestore.runTransaction((transaction) => {
          transactionCallbackInvocations++;
          return callback(transaction as unknown as DailyRewardTransactionLike);
        }),
    };

    const results = await Promise.allSettled(
      Array.from({ length: claimCount }, () => claimDailyReward(uid, database)),
    );
    const fulfilled = results.filter(
      (result): result is PromiseFulfilledResult<Awaited<ReturnType<typeof claimDailyReward>>> =>
        result.status === "fulfilled",
    );
    const rejected = results.filter(
      (result): result is PromiseRejectedResult => result.status === "rejected",
    );

    assert.equal(fulfilled.length, 1, "exactly one parallel claim must succeed");
    assert.equal(rejected.length, claimCount - 1);
    for (const result of rejected) {
      assert.ok(
        result.reason instanceof DailyRewardCooldownError,
        "losing claims must receive the cooldown outcome",
      );
      assert.equal(result.reason.status.canClaim, false);
      assert.ok(result.reason.status.remainingSeconds > 0);
    }
    assert.ok(
      transactionCallbackInvocations > claimCount,
      "Firestore should retry at least one callback under this contention",
    );

    const walletSnapshot = await wallet.get();
    assert.equal(walletSnapshot.get("coins"), 135);
    assert.equal(walletSnapshot.get("diamonds"), 9);
    assert.equal(walletSnapshot.get("dailyRewardIndex"), 1);
    const lastClaimAt = walletSnapshot.get("dailyRewardLastClaimAt");
    assert.ok(lastClaimAt instanceof Timestamp);
    assert.ok(Math.abs(Date.now() - lastClaimAt.toMillis()) < 30_000);
    assert.ok(walletSnapshot.get("updatedAt") instanceof Timestamp);

    const history = await wallet.collection("transactions")
      .where("reason", "==", "daily_reward")
      .get();
    assert.equal(history.size, 1, "only one daily reward history record may exist");
    assert.equal(history.docs[0].get("type"), "credit");
    assert.equal(history.docs[0].get("currency"), "coins");
    assert.equal(history.docs[0].get("amount"), 10);
    assert.ok(history.docs[0].get("createdAt") instanceof Timestamp);

    // The assertion above confirms that this run exercised an SDK callback
    // retry; stable single-history persistence is checked below.
    console.log(
      `Firestore Emulator parallel claims=${claimCount}; ` +
        `transaction callbacks=${transactionCallbackInvocations}`,
    );

    const batch = firestore.batch();
    batch.delete(wallet);
    for (const document of history.docs) batch.delete(document.ref);
    await batch.commit();
  }

  it("serializes two simultaneous claims to one reward", async () => {
    await runParallelClaims(2);
  });

  it("serializes four simultaneous claims to one reward", async () => {
    await runParallelClaims(4);
  });
});
