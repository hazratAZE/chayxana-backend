import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { deleteApp, initializeApp, type App } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import {
  chargeRoomStake, forfeitRoomStake, payRoomPrize, refundRoomStake, type StakeDatabaseLike,
} from "../src/services/roomStakes.js";
import { recoverLostStakes, sendHeartbeat } from "../src/services/stakeRecovery.js";

const isLocalEmulator = /^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(
  process.env.FIRESTORE_EMULATOR_HOST ?? "",
);

(isLocalEmulator ? describe : describe.skip)("Stake recovery (Firestore emulator)", () => {
  const MINUTE = 60_000;
  let app: App;
  let firestore: Firestore;
  let database: StakeDatabaseLike;
  let crashed: string;

  before(() => {
    app = initializeApp({ projectId: "demo-stake-recovery" }, `recovery-${randomUUID()}`);
    firestore = getFirestore(app);
    database = firestore as unknown as StakeDatabaseLike;
  });
  after(() => deleteApp(app));
  beforeEach(async () => {
    await firestore.recursiveDelete(firestore.collection("openStakes"));
    crashed = randomUUID();
    await sendHeartbeat(firestore, crashed);
  });

  /** A new player (250 coins) who pays 100 for a game on [serverId]. */
  const pay = async (serverId = crashed) => {
    const stake = { uid: randomUUID(), amount: 100, roomId: randomUUID(), sessionId: randomUUID() };
    await chargeRoomStake(stake, database, undefined, serverId);
    return stake;
  };
  const coins = async ({ uid }: { uid: string }) => (await firestore.doc(`wallets/${uid}`).get()).get("coins");
  const recover = (minutes: number) => recoverLostStakes(firestore, Date.now() + minutes * MINUTE, "new-server");
  const open = async () => (await firestore.collection("openStakes").get()).size;

  it("gives the stakes of a dead server back, once", async () => {
    const players = [await pay(), await pay(), await pay()];
    assert.equal(await recover(1), 0);
    const [first, second] = await Promise.all([recover(6), recover(6)]);
    assert.equal(first + second, 3);
    for (const player of players) assert.equal(await coins(player), 250);
    assert.equal(await open(), 0);
    assert.equal(await recover(60), 0);
    // The old server was only cut off and wants to pay the prize now.
    assert.equal(await payRoomPrize(players[0], database), false);
    assert.equal(await coins(players[0]), 250);
  });

  it("leaves finished games alone: winners, losers and refunds", async () => {
    const [winner, loser, refunded] = [await pay(), await pay(), await pay()];
    await payRoomPrize(winner, database);
    await forfeitRoomStake(loser, database);
    await refundRoomStake(refunded, database);
    assert.equal(await open(), 0);
    assert.equal(await recover(60), 0);
    assert.deepEqual([await coins(winner), await coins(loser), await coins(refunded)], [350, 150, 250]);
  });

  it("does not touch games on servers that are alive, nor its own", async () => {
    const other = randomUUID();
    const [running, own] = [await pay(other), await pay("new-server")];
    const later = Date.now() + 30 * MINUTE;
    await firestore.doc(`gameServers/${other}`).set({ lastSeenAt: new Date(later - MINUTE) });
    assert.equal(await recoverLostStakes(firestore, later, "new-server"), 0);
    assert.deepEqual([await coins(running), await coins(own)], [150, 150]);
    assert.equal(await open(), 2);
  });

  it("is not stopped by a deleted or damaged wallet", async () => {
    const [deleted, damaged, normal] = [await pay(), await pay(), await pay()];
    await firestore.recursiveDelete(firestore.doc(`wallets/${deleted.uid}`));
    await firestore.doc(`wallets/${damaged.uid}`).update({ coins: "?" });
    assert.equal(await recover(6), 1);
    assert.equal(await coins(normal), 250);
    // Only the damaged one is left, to be tried again.
    assert.equal(await open(), 1);
  });
});
