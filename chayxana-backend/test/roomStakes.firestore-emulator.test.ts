import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { deleteApp, initializeApp, type App } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import {
  chargeRoomStake,
  InsufficientBalanceError,
  payRoomPrize,
  refundRoomStake,
  type StakeDatabaseLike,
} from "../src/services/roomStakes.js";

const isLocalEmulator = /^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(
  process.env.FIRESTORE_EMULATOR_HOST ?? "",
);

(isLocalEmulator ? describe : describe.skip)("Room stakes Firestore Emulator", () => {
  let app: App;
  let firestore: Firestore;
  let database: StakeDatabaseLike;

  before(() => {
    app = initializeApp({ projectId: "demo-room-stakes" }, `room-stakes-${randomUUID()}`);
    firestore = getFirestore(app);
    database = firestore as unknown as StakeDatabaseLike;
  });
  after(() => deleteApp(app));

  const stakeFor = (uid: string, amount: number) =>
    ({ uid, amount, roomId: randomUUID(), sessionId: randomUUID() });
  const wallet = (uid: string) => firestore.collection("wallets").doc(uid);
  const coins = async (uid: string) => (await wallet(uid).get()).get("coins");

  it("gives a new player 250 coins, charges once and refunds once", async () => {
    const stake = stakeFor(randomUUID(), 100);
    await chargeRoomStake(stake, database);
    await chargeRoomStake(stake, database);
    assert.equal(await coins(stake.uid), 150);

    const refunds = await Promise.all([
      refundRoomStake(stake, database),
      refundRoomStake(stake, database),
    ]);
    assert.deepEqual(refunds.sort(), [false, true]);
    assert.equal(await coins(stake.uid), 250);

    const history = await wallet(stake.uid).collection("transactions").get();
    assert.deepEqual(
      history.docs.map((doc) => [doc.get("type"), doc.get("amount"), doc.get("reason")]).sort(),
      [
        ["credit", 100, "domino365_stake_refund"],
        ["credit", 250, "welcome_bonus"],
        ["debit", 100, "domino365_stake"],
      ],
    );
  });

  it("never overdraws when two rooms are joined at the same time", async () => {
    const uid = randomUUID();
    const results = await Promise.allSettled([
      chargeRoomStake(stakeFor(uid, 250), database),
      chargeRoomStake(stakeFor(uid, 250), database),
    ]);
    const rejected = results.filter((result) => result.status === "rejected");
    assert.equal(rejected.length, 1);
    assert.ok((rejected[0] as PromiseRejectedResult).reason instanceof InsufficientBalanceError);
    assert.equal(await coins(uid), 0);
  });

  it("pays a winner once and never also refunds the seat", async () => {
    const stake = stakeFor(randomUUID(), 100);
    await chargeRoomStake(stake, database);
    assert.equal(await payRoomPrize(stake, database), true);
    assert.equal(await payRoomPrize(stake, database), false);
    assert.equal(await refundRoomStake(stake, database), false);
    assert.equal(await coins(stake.uid), 350);
  });

  it("refunds nothing when the stake was never charged", async () => {
    const stake = stakeFor(randomUUID(), 100);
    assert.equal(await refundRoomStake(stake, database), false);
  });
});
